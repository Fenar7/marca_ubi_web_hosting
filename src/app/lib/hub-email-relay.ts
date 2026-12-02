/**
 * @file hub-email-relay.ts
 * @description Custom transactional SMTP / webhook relay for Marca Ubi Client Hub notifications.
 *              Strictly sends from the masked system identity (`notifications@hub.marcaubi.com`),
 *              sanitizes all headers against CRLF injection, escapes HTML entities in editorial
 *              templates, and never leaks internal staff email addresses or phone numbers.
 * @module lib/hub-email-relay
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import net from 'node:net';
import tls from 'node:tls';
import crypto from 'node:crypto';

export const HUB_MASKED_SENDER_EMAIL = 'notifications@hub.marcaubi.com';
export const HUB_MASKED_SENDER_NAME = 'Marca Ubi Client Hub';

export type HubEmailTemplateKind =
  | 'seat_invite'
  | 'password_reset'
  | 'kill_switch_notice'
  | 'security_alert';

export interface HubEmailRelayResult {
  delivered: boolean;
  channel: 'smtp' | 'webhook' | 'console_audit';
  messageId: string;
  sanitizedRecipient: string;
  error?: string;
}

export interface HubInviteEmailInput {
  recipientEmail: string;
  recipientName: string;
  projectCode: string;
  projectTitle: string;
  temporaryPassword: string;
  hubLoginUrl: string;
  expiresInHours?: number;
}

export interface HubPasswordResetEmailInput {
  recipientEmail: string;
  recipientName: string;
  projectCode: string;
  temporaryPassword: string;
  hubLoginUrl: string;
  expiresInHours?: number;
}

export interface HubKillSwitchEmailInput {
  recipientEmail: string;
  recipientName: string;
  projectCode: string;
  projectTitle: string;
}

export interface HubSecurityAlertEmailInput {
  recipientEmail: string;
  projectCode: string;
  summary: string;
}

/**
 * Strips CR, LF, and ASCII control characters from email headers/subjects to prevent
 * SMTP header injection (CWE-93).
 */
export function sanitizeSmtpHeaderValue(raw: string, maxLength: number = 180): string {
  return raw.replace(/[\r\n\x00-\x1f\x7f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

/**
 * Escapes HTML special characters to prevent markup/script injection in HTML email bodies.
 */
export function escapeEmailHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Masks an email address for structured audit logs (e.g. `c***@acme.com`) so raw client
 * addresses never appear in plaintext server logs.
 */
export function maskRecipientForAudit(email: string): string {
  const clean = email.trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 1) {
    return '***';
  }
  return `${clean.slice(0, 1)}***${clean.slice(atIdx)}`;
}

function buildEditorialHtmlFrame(eyebrow: string, heading: string, bodyHtml: string): string {
  return [
    '<!DOCTYPE html>',
    '<html lang="en"><head><meta charset="utf-8" /></head>',
    '<body style="margin:0;padding:32px 16px;background:#f5f5f3;color:#111111;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Helvetica,Arial,sans-serif;">',
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e4e4e0;border-radius:10px;overflow:hidden;">',
    '<tr><td style="padding:24px 28px;border-bottom:1px solid #e4e4e0;background:#111111;color:#ffffff;">',
    `<div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#ea002a;font-weight:600;">${escapeEmailHtml(eyebrow)}</div>`,
    `<h1 style="margin:8px 0 0;font-size:20px;line-height:1.3;font-weight:600;color:#ffffff;">${escapeEmailHtml(heading)}</h1>`,
    '</td></tr>',
    `<tr><td style="padding:28px;font-size:14px;line-height:1.6;color:#111111;">${bodyHtml}</td></tr>`,
    '<tr><td style="padding:16px 28px;border-top:1px solid #e4e4e0;background:#f5f5f3;font-size:12px;color:#454542;">',
    'Sent automatically by Marca Ubi Client Hub (notifications@hub.marcaubi.com). Replies to this address are not monitored; please sign in to your Hub workspace.',
    '</td></tr></table></body></html>',
  ].join('');
}

interface SmtpSendPayload {
  to: string;
  subject: string;
  html: string;
  text: string;
  template: HubEmailTemplateKind;
}

function readSmtpResponse(socket: net.Socket | tls.TLSSocket, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('SMTP socket response timeout'));
    }, timeoutMs);

    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/).filter(Boolean);
      const last = lines[lines.length - 1];
      if (last && /^\d{3}\s/.test(last)) {
        cleanup();
        resolve(buffer);
      }
    };

    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };

    const cleanup = () => {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
    };

    socket.on('data', onData);
    socket.on('error', onError);
  });
}

async function sendSmtpCommand(
  socket: net.Socket | tls.TLSSocket,
  command: string,
  expectedPrefix: string,
  timeoutMs: number
): Promise<string> {
  socket.write(`${command}\r\n`);
  const resp = await readSmtpResponse(socket, timeoutMs);
  if (!resp.trim().startsWith(expectedPrefix)) {
    throw new Error(`SMTP rejected command (${expectedPrefix} expected): ${resp.trim().slice(0, 120)}`);
  }
  return resp;
}

async function dispatchViaDirectSmtp(payload: SmtpSendPayload, messageId: string): Promise<void> {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || '587');
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || '';
  const timeoutMs = 5000;

  if (!host || !Number.isFinite(port) || port <= 0) {
    throw new Error('SMTP_HOST is not configured');
  }

  const useImplicitTls = port === 465;
  let socket: net.Socket | tls.TLSSocket = useImplicitTls
    ? tls.connect({ host, port, servername: host })
    : net.createConnection({ host, port });

  try {
    const greeting = await readSmtpResponse(socket, timeoutMs);
    if (!greeting.trim().startsWith('220')) {
      throw new Error(`Unexpected SMTP greeting: ${greeting.trim().slice(0, 80)}`);
    }

    await sendSmtpCommand(socket, 'EHLO hub.marcaubi.com', '250', timeoutMs);

    if (!useImplicitTls) {
      await sendSmtpCommand(socket, 'STARTTLS', '220', timeoutMs);
      socket = tls.connect({ socket, servername: host });
      await sendSmtpCommand(socket, 'EHLO hub.marcaubi.com', '250', timeoutMs);
    }

    if (user && pass) {
      const authToken = Buffer.from(`\0${user}\0${pass}`, 'utf8').toString('base64');
      await sendSmtpCommand(socket, `AUTH PLAIN ${authToken}`, '235', timeoutMs);
    }

    const fromEmail = sanitizeSmtpHeaderValue(
      process.env.SMTP_FROM_EMAIL || HUB_MASKED_SENDER_EMAIL,
      120
    );
    const toEmail = sanitizeSmtpHeaderValue(payload.to, 254);

    await sendSmtpCommand(socket, `MAIL FROM:<${fromEmail}>`, '250', timeoutMs);
    await sendSmtpCommand(socket, `RCPT TO:<${toEmail}>`, '250', timeoutMs);
    await sendSmtpCommand(socket, 'DATA', '354', timeoutMs);

    const safeSubject = sanitizeSmtpHeaderValue(payload.subject, 160);
    const mimeBoundary = `marca-hub-${crypto.randomBytes(8).toString('hex')}`;
    const rawMessage = [
      `From: ${HUB_MASKED_SENDER_NAME} <${fromEmail}>`,
      `To: <${toEmail}>`,
      `Reply-To: <${fromEmail}>`,
      `Subject: ${safeSubject}`,
      `Message-ID: <${messageId}@hub.marcaubi.com>`,
      'MIME-Version: 1.0',
      `Content-Type: multipart/alternative; boundary="${mimeBoundary}"`,
      '',
      `--${mimeBoundary}`,
      'Content-Type: text/plain; charset=utf-8',
      '',
      payload.text.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..'),
      '',
      `--${mimeBoundary}`,
      'Content-Type: text/html; charset=utf-8',
      '',
      payload.html.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..'),
      '',
      `--${mimeBoundary}--`,
      '.',
    ].join('\r\n');

    await sendSmtpCommand(socket, rawMessage, '250', timeoutMs);
    socket.write('QUIT\r\n');
  } finally {
    socket.destroy();
  }
}

async function dispatchHubEmail(payload: SmtpSendPayload): Promise<HubEmailRelayResult> {
  const messageId = crypto.randomUUID();
  const sanitizedRecipient = maskRecipientForAudit(payload.to);
  const safeRecipient = sanitizeSmtpHeaderValue(payload.to, 254);
  const safeSubject = sanitizeSmtpHeaderValue(payload.subject, 180);

  const webhookUrl = process.env.HUB_SMTP_WEBHOOK_URL?.trim();
  if (webhookUrl) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const response = await fetch(webhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(process.env.HUB_SMTP_WEBHOOK_TOKEN
            ? { Authorization: `Bearer ${process.env.HUB_SMTP_WEBHOOK_TOKEN}` }
            : {}),
        },
        body: JSON.stringify({
          from: `${HUB_MASKED_SENDER_NAME} <${HUB_MASKED_SENDER_EMAIL}>`,
          to: safeRecipient,
          subject: safeSubject,
          html: payload.html,
          text: payload.text,
          messageId,
          template: payload.template,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Webhook responded with HTTP ${response.status}`);
      }
      return {
        delivered: true,
        channel: 'webhook',
        messageId,
        sanitizedRecipient,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[HUB_EMAIL_RELAY] Webhook delivery failed:', { messageId, template: payload.template, msg });
      return {
        delivered: false,
        channel: 'webhook',
        messageId,
        sanitizedRecipient,
        error: msg,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  if (process.env.SMTP_HOST?.trim()) {
    try {
      await dispatchViaDirectSmtp({ ...payload, to: safeRecipient, subject: safeSubject }, messageId);
      return {
        delivered: true,
        channel: 'smtp',
        messageId,
        sanitizedRecipient,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('[HUB_EMAIL_RELAY] Direct SMTP delivery failed:', { messageId, template: payload.template, msg });
      return {
        delivered: false,
        channel: 'smtp',
        messageId,
        sanitizedRecipient,
        error: msg,
      };
    }
  }

  console.info('[HUB_EMAIL_RELAY] Audit fallback (SMTP/webhook unconfigured):', {
    messageId,
    template: payload.template,
    sender: HUB_MASKED_SENDER_EMAIL,
    recipient: sanitizedRecipient,
  });
  return {
    delivered: true,
    channel: 'console_audit',
    messageId,
    sanitizedRecipient,
  };
}

/**
 * Dispatches an onboarding invite email with a 72-hour temporary password to a newly provisioned Client Hub seat.
 */
export async function dispatchHubInviteEmail(
  input: HubInviteEmailInput
): Promise<HubEmailRelayResult> {
  const ttlHours = input.expiresInHours ?? 72;
  const safeName = escapeEmailHtml(input.recipientName);
  const safeProject = escapeEmailHtml(`${input.projectCode} · ${input.projectTitle}`);
  const safePassword = escapeEmailHtml(input.temporaryPassword);
  const safeUrl = escapeEmailHtml(input.hubLoginUrl);

  const html = buildEditorialHtmlFrame(
    'Client Hub Access Provisioned',
    `Welcome to ${input.projectCode}`,
    `<p>Hello ${safeName},</p>
     <p>Your private Marca Ubi Client Hub seat for <strong>${safeProject}</strong> is ready.</p>
     <p style="background:#f5f5f3;border:1px solid #e4e4e0;border-radius:8px;padding:14px 16px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;">
       Temporary Password (expires in ${ttlHours} hours):<br />
       <strong>${safePassword}</strong>
     </p>
     <p>You will be required to set a permanent password on your first sign-in.</p>
     <p><a href="${safeUrl}" style="display:inline-block;padding:11px 18px;background:#ea002a;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Sign In to Client Hub</a></p>`
  );

  const text = [
    `Hello ${input.recipientName},`,
    `Your Marca Ubi Client Hub seat for ${input.projectCode} (${input.projectTitle}) is ready.`,
    `Sign in URL: ${input.hubLoginUrl}`,
    `Temporary password (valid for ${ttlHours} hours): ${input.temporaryPassword}`,
    'You will be required to choose a permanent password on first login.',
  ].join('\n\n');

  return dispatchHubEmail({
    to: input.recipientEmail,
    subject: `Client Hub Access Ready — ${sanitizeSmtpHeaderValue(input.projectCode, 32)}`,
    html,
    text,
    template: 'seat_invite',
  });
}

/**
 * Dispatches a forced temporary password reset notification to an existing Client Hub member.
 */
export async function dispatchHubPasswordResetEmail(
  input: HubPasswordResetEmailInput
): Promise<HubEmailRelayResult> {
  const ttlHours = input.expiresInHours ?? 72;
  const safeName = escapeEmailHtml(input.recipientName);
  const safeCode = escapeEmailHtml(input.projectCode);
  const safePassword = escapeEmailHtml(input.temporaryPassword);
  const safeUrl = escapeEmailHtml(input.hubLoginUrl);

  const html = buildEditorialHtmlFrame(
    'Security Credential Reset',
    `New Temporary Password · ${input.projectCode}`,
    `<p>Hello ${safeName},</p>
     <p>An administrator issued a mandatory password reset for your Client Hub account on project <strong>${safeCode}</strong>. All previous active sessions have been signed out.</p>
     <p style="background:#f5f5f3;border:1px solid #e4e4e0;border-radius:8px;padding:14px 16px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;">
       Temporary Password (expires in ${ttlHours} hours):<br />
       <strong>${safePassword}</strong>
     </p>
     <p><a href="${safeUrl}" style="display:inline-block;padding:11px 18px;background:#111111;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600;">Sign In &amp; Reset Password</a></p>`
  );

  const text = [
    `Hello ${input.recipientName},`,
    `A mandatory password reset was issued for your Client Hub seat (${input.projectCode}).`,
    `Sign in URL: ${input.hubLoginUrl}`,
    `Temporary password (valid for ${ttlHours} hours): ${input.temporaryPassword}`,
  ].join('\n\n');

  return dispatchHubEmail({
    to: input.recipientEmail,
    subject: `Client Hub Password Reset — ${sanitizeSmtpHeaderValue(input.projectCode, 32)}`,
    html,
    text,
    template: 'password_reset',
  });
}

/**
 * Dispatches a masked notice when a project's Client Hub access is suspended via Kill Switch.
 */
export async function dispatchHubKillSwitchNotice(
  input: HubKillSwitchEmailInput
): Promise<HubEmailRelayResult> {
  const safeName = escapeEmailHtml(input.recipientName);
  const safeProject = escapeEmailHtml(`${input.projectCode} · ${input.projectTitle}`);

  const html = buildEditorialHtmlFrame(
    'Workspace Status Notice',
    `Client Hub Paused — ${input.projectCode}`,
    `<p>Hello ${safeName},</p>
     <p>Client Hub access for <strong>${safeProject}</strong> has been paused by agency administration. Active sessions have been signed out.</p>`
  );

  const text = `Hello ${input.recipientName}, Client Hub access for ${input.projectCode} (${input.projectTitle}) has been paused by agency administration.`;

  return dispatchHubEmail({
    to: input.recipientEmail,
    subject: `Client Hub Status Update — ${sanitizeSmtpHeaderValue(input.projectCode, 32)}`,
    html,
    text,
    template: 'kill_switch_notice',
  });
}

/**
 * Dispatches a generic security notification using masked sender identity.
 */
export async function dispatchHubSecurityAlert(
  input: HubSecurityAlertEmailInput
): Promise<HubEmailRelayResult> {
  const safeCode = escapeEmailHtml(input.projectCode);
  const safeSummary = escapeEmailHtml(input.summary);

  const html = buildEditorialHtmlFrame(
    'Client Hub Security Alert',
    `Security Notice · ${input.projectCode}`,
    `<p>Project <strong>${safeCode}</strong> generated a security alert:</p><p>${safeSummary}</p>`
  );

  return dispatchHubEmail({
    to: input.recipientEmail,
    subject: `Client Hub Security Alert — ${sanitizeSmtpHeaderValue(input.projectCode, 32)}`,
    html,
    text: `Security notice for ${input.projectCode}: ${input.summary}`,
    template: 'security_alert',
  });
}
