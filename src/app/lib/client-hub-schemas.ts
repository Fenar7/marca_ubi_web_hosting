/**
 * @file client-hub-schemas.ts
 * @description Canonical pure-TypeScript validation, anti-bypass DLP classification,
 *              Google Drive URL normalization, audio binary magic-byte inspection, and
 *              deterministic progress calculation helpers for Client Hub.
 *              Strictly zero `'use server'`, zero database calls, and zero DOM dependencies.
 * @module lib/client-hub-schemas
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { z } from 'zod';
import type { ClientWorkMilestone } from '@/types/crm';
import type {
  HubDlpIncidentType,
  HubDriveResourceType,
  HubVoiceMimeType,
} from '@/types/client-hub';

export const HUB_REACTION_EMOJIS = ['👍', '✅', '❤️', '🔥', '👀', '🙌'] as const;
export const HUB_VOICE_MIME_TYPES = [
  'audio/mp4',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/webm',
  'audio/webm;codecs=opus',
  'audio/ogg',
  'audio/ogg;codecs=opus',
] as const;
export const MAX_VOICE_DURATION_MS = 125_000;
export const VOICE_WARNING_AT_MS = 110_000;
export const MIN_VOICE_DURATION_MS = 800;
export const MAX_VOICE_BYTES = 2_621_440;
export const VOICE_WAVEFORM_BAR_COUNT = 64;
export const HUB_STORAGE_ALERT_BYTES = 681_574_400;
export const HUB_STORAGE_SOFT_CAP_BYTES = 838_860_800;
export const DLP_REDACTION_PLACEHOLDER =
  '[Contact info redacted: keep project communication inside Marca Ubi Hub]';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DRIVE_ID_PATTERN = /^[A-Za-z0-9_-]{10,128}$/;
const RESOURCE_KEY_PATTERN = /^[A-Za-z0-9_-]{6,64}$/;
const VOICE_STORAGE_PATH_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$/;
const UTF8_ENCODER = new TextEncoder();

function emptyToNull(value: unknown): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  }
  return value;
}

function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).length;
}

function isValidStrictCalendarDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
    return false;
  }
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const uuidField = (label: string) =>
  z.string({ message: `${label} is required.` }).trim().regex(UUID_PATTERN, `${label} must be a valid UUID.`);

/**
 * Validates that a candidate URL is an absolute HTTP(S) link free of control characters,
 * embedded credentials, or dangerous pseudo-schemes (`javascript:`, `data:`, `vbscript:`).
 */
export function isSafeHttpUrl(raw: string | null | undefined): boolean {
  if (!raw || typeof raw !== 'string') {
    return false;
  }

  if (/[\x00-\x1f\x7f]/.test(raw)) {
    return false;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    return Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export interface ParsedGoogleDriveUrl {
  raw_url: string;
  canonical_url: string;
  preview_embed_url: string;
  drive_file_id: string;
  resource_type: HubDriveResourceType;
  resource_key: string | null;
}

/**
 * Normalizes supported Google Drive / Docs / Sheets / Slides / Folder links into
 * canonical embeddable preview URLs while preserving optional `resourcekey` tokens.
 */
export function parseGoogleDriveUrl(rawUrl: string): ParsedGoogleDriveUrl | null {
  if (!isSafeHttpUrl(rawUrl)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' || parsed.port !== '') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== 'drive.google.com' && host !== 'docs.google.com') {
    return null;
  }

  const rawKey = parsed.searchParams.get('resourcekey');
  const resourceKey = rawKey && RESOURCE_KEY_PATTERN.test(rawKey) ? rawKey : null;
  const rkSuffix = resourceKey ? `?resourcekey=${encodeURIComponent(resourceKey)}` : '';

  const path = parsed.pathname;

  const docMatch = path.match(/^\/document(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]{10,128})(?:\/|$)/);
  if (docMatch && host === 'docs.google.com') {
    const id = docMatch[1];
    return {
      raw_url: rawUrl.trim(),
      canonical_url: `https://docs.google.com/document/d/${id}/view${rkSuffix}`,
      preview_embed_url: `https://docs.google.com/document/d/${id}/preview${rkSuffix}`,
      drive_file_id: id,
      resource_type: 'document',
      resource_key: resourceKey,
    };
  }

  const sheetMatch = path.match(/^\/spreadsheets(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]{10,128})(?:\/|$)/);
  if (sheetMatch && host === 'docs.google.com') {
    const id = sheetMatch[1];
    return {
      raw_url: rawUrl.trim(),
      canonical_url: `https://docs.google.com/spreadsheets/d/${id}/view${rkSuffix}`,
      preview_embed_url: `https://docs.google.com/spreadsheets/d/${id}/preview${rkSuffix}`,
      drive_file_id: id,
      resource_type: 'spreadsheet',
      resource_key: resourceKey,
    };
  }

  const slideMatch = path.match(/^\/presentation(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]{10,128})(?:\/|$)/);
  if (slideMatch && host === 'docs.google.com') {
    const id = slideMatch[1];
    return {
      raw_url: rawUrl.trim(),
      canonical_url: `https://docs.google.com/presentation/d/${id}/view${rkSuffix}`,
      preview_embed_url: `https://docs.google.com/presentation/d/${id}/embed${rkSuffix}`,
      drive_file_id: id,
      resource_type: 'presentation',
      resource_key: resourceKey,
    };
  }

  if (host === 'drive.google.com') {
    const folderMatch = path.match(/^\/drive(?:\/u\/\d+)?\/folders\/([A-Za-z0-9_-]{10,128})(?:\/|$)/);
    if (folderMatch) {
      const id = folderMatch[1];
      const folderQuery = resourceKey
        ? `?id=${encodeURIComponent(id)}&resourcekey=${encodeURIComponent(resourceKey)}`
        : `?id=${encodeURIComponent(id)}`;
      return {
        raw_url: rawUrl.trim(),
        canonical_url: `https://drive.google.com/drive/folders/${id}${rkSuffix}`,
        preview_embed_url: `https://drive.google.com/embeddedfolderview${folderQuery}`,
        drive_file_id: id,
        resource_type: 'folder',
        resource_key: resourceKey,
      };
    }

    const fileMatch = path.match(/^\/file(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]{10,128})(?:\/|$)/);
    if (fileMatch) {
      const id = fileMatch[1];
      return {
        raw_url: rawUrl.trim(),
        canonical_url: `https://drive.google.com/file/d/${id}/view${rkSuffix}`,
        preview_embed_url: `https://drive.google.com/file/d/${id}/preview${rkSuffix}`,
        drive_file_id: id,
        resource_type: 'file',
        resource_key: resourceKey,
      };
    }

    if (path === '/open' || path === '/uc') {
      const queryId = parsed.searchParams.get('id');
      if (queryId && DRIVE_ID_PATTERN.test(queryId)) {
        return {
          raw_url: rawUrl.trim(),
          canonical_url: `https://drive.google.com/file/d/${queryId}/view${rkSuffix}`,
          preview_embed_url: `https://drive.google.com/file/d/${queryId}/preview${rkSuffix}`,
          drive_file_id: queryId,
          resource_type: 'file',
          resource_key: resourceKey,
        };
      }
    }
  }

  return null;
}

const MP4_AUDIO_MAJOR_BRANDS = new Set([
  'M4A ',
  'mp41',
  'mp42',
  'isom',
  'iso2',
  'iso5',
  'iso6',
  'qt  ',
]);

const POLYGLOT_HTML_MARKERS = [
  '<svg',
  '<html',
  '<!doctype',
  '<script',
  '<?xml',
  '<!--',
  '<body',
  '<iframe',
  '<img',
] as const;

/**
 * Inspects initial binary magic bytes of uploaded voice notes to block disguised HTML/SVG/scripts.
 * Pure Web-API implementation (zero Node `Buffer` dependency) safe across Edge, Node, and browser workers.
 */
export function verifyAudioMagicBytes(bytes: Uint8Array, mime: HubVoiceMimeType): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 12 || bytes.byteLength > MAX_VOICE_BYTES) {
    return false;
  }

  const headSlice = bytes.subarray(0, Math.min(bytes.byteLength, 256));
  const headAscii = new TextDecoder('latin1').decode(headSlice);
  const headLower = headAscii.trimStart().toLowerCase();

  for (const marker of POLYGLOT_HTML_MARKERS) {
    if (headLower.includes(marker)) {
      return false;
    }
  }

  const baseMime = mime.split(';')[0].trim();

  if (baseMime === 'audio/mp4') {
    const boxSize =
      ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
    const hasFtyp =
      bytes[4] === 0x66 &&
      bytes[5] === 0x74 &&
      bytes[6] === 0x79 &&
      bytes[7] === 0x70;
    const majorBrand = headAscii.slice(8, 12);
    return (
      hasFtyp &&
      boxSize >= 12 &&
      boxSize <= 128 &&
      boxSize <= bytes.byteLength &&
      MP4_AUDIO_MAJOR_BRANDS.has(majorBrand)
    );
  }

  if (baseMime === 'audio/webm') {
    return (
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3
    );
  }

  if (baseMime === 'audio/ogg') {
    return (
      bytes[0] === 0x4f &&
      bytes[1] === 0x67 &&
      bytes[2] === 0x67 &&
      bytes[3] === 0x53
    );
  }

  return false;
}

const NUMBER_WORD_DIGITS: Readonly<Record<string, string>> = {
  zero: '0',
  oh: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
};

const EXEMPT_LITERAL_PATTERNS: readonly RegExp[] = [
  /\b\d{4}-\d{2}-\d{2}\b/g,
  /\b(?:PRJ|ESC|LD)-\d{1,6}(?!\d)/gi,
  /(?:₹|\$|€|£)\s*(?:\d{1,3}(?:,\d{3}){1,2}|\d{1,6})(?:\.\d{1,2})?(?![\d,])/g,
];

const SPELLED_WORD_PATTERN =
  /\b(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/gi;

const EMAIL_PATTERN = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const PHONE_CANDIDATE_PATTERN = /(?:\+?\d[\s(),_./-]*){7,}\d/g;
const EXTERNAL_HANDLE_PATTERNS: ReadonlyArray<{ type: HubDlpIncidentType; regex: RegExp }> = [
  { type: 'whatsapp_link', regex: /(?:wa\.me|chat\.whatsapp\.com|api\.whatsapp\.com)\s*\/\s*[^\s]+/gi },
  { type: 'telegram_link', regex: /(?:t\.me|telegram\.me)\s*\/\s*\+?[a-z0-9_-]{3,}/gi },
  { type: 'external_booking_link', regex: /(?:calendly\.com|cal\.com|linkedin\.com\s*\/\s*in)\s*\/\s*[^\s]+/gi },
];

export interface HubDlpScanResult {
  flagged: boolean;
  incidentType: HubDlpIncidentType | null;
  matchedPatterns: string[];
  sanitizedBody: string;
}

/**
 * Normalizes obfuscated text (NFKC, zero-width stripping, `[at]`/`[dot]`, spelled-out digits)
 * and scans for phone numbers, email addresses, and external messaging/booking links before
 * filtering out strictly matched project whitelist entries.
 */
export function scanHubTextForDlp(
  text: string,
  whitelistValues: readonly string[] = []
): HubDlpScanResult {
  if (!text || typeof text !== 'string') {
    return { flagged: false, incidentType: null, matchedPatterns: [], sanitizedBody: '' };
  }

  let normalized = text
    .normalize('NFKC')
    .replace(/[\u034F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u00AD]/g, '')
    .replace(/\s*(?:\[at\]|\(at\)|\{at\}|<at>|_at_|\(a\)|\bat\b)\s*/gi, '@')
    .replace(/\s*(?:\[dot\]|\(dot\)|\{dot\}|<dot>|_dot_|\bdot\b)\s*/gi, '.')
    .replace(/\s*@\s*/g, '@')
    .replace(/(?<=[a-z0-9])\s*\.\s*(?=[a-z0-9])/gi, '.');

  const wordMatches = normalized.match(SPELLED_WORD_PATTERN);
  const digitCount = (normalized.match(/\d/g) ?? []).length;
  if (wordMatches && (wordMatches.length >= 3 || (wordMatches.length >= 1 && digitCount >= 4))) {
    normalized = normalized.replace(
      SPELLED_WORD_PATTERN,
      (word) => NUMBER_WORD_DIGITS[word.toLowerCase()] ?? word
    );
  }

  let inspectionTarget = normalized;
  for (const exempt of EXEMPT_LITERAL_PATTERNS) {
    inspectionTarget = inspectionTarget.replace(exempt, ' ');
  }

  const normalizedWhitelist = whitelistValues
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 3);
  const whitelistDigits = whitelistValues
    .map((w) => w.replace(/\D/g, ''))
    .filter((d) => d.length >= 7);

  const matchedPatterns: string[] = [];
  let incidentType: HubDlpIncidentType | null = null;

  const setIncident = (nextType: HubDlpIncidentType, match: string) => {
    const hadObfuscation =
      text !== normalized && (nextType === 'email_address' || nextType === 'phone_number');
    const resolvedType = hadObfuscation ? 'obfuscated_contact' : nextType;
    if (!incidentType) {
      incidentType = resolvedType;
    }
    if (!matchedPatterns.includes(match)) {
      matchedPatterns.push(match);
    }
  };

  for (const { type, regex } of EXTERNAL_HANDLE_PATTERNS) {
    const hits = inspectionTarget.match(regex);
    if (hits) {
      for (const hit of hits) {
        const lowerHit = hit.toLowerCase().replace(/\s+/g, '');
        const whitelisted = normalizedWhitelist.some((w) => lowerHit === w);
        if (!whitelisted) {
          setIncident(type, hit);
        }
      }
    }
  }

  const emailHits = inspectionTarget.match(EMAIL_PATTERN);
  if (emailHits) {
    for (const email of emailHits) {
      const lowerEmail = email.toLowerCase();
      const whitelisted = normalizedWhitelist.some(
        (clean) => clean === lowerEmail || lowerEmail.endsWith(`@${clean}`)
      );
      if (!whitelisted) {
        setIncident('email_address', email);
      }
    }
  }

  const phoneHits = inspectionTarget.match(PHONE_CANDIDATE_PATTERN);
  if (phoneHits) {
    for (const rawPhone of phoneHits) {
      const digitsOnly = rawPhone.replace(/\D/g, '');
      const whitelisted = whitelistDigits.some((wDigits) => wDigits === digitsOnly);
      if (digitsOnly.length >= 7 && !whitelisted) {
        setIncident('phone_number', rawPhone.trim());
      }
    }
  }

  const flagged = matchedPatterns.length > 0;
  return {
    flagged,
    incidentType,
    matchedPatterns,
    sanitizedBody: flagged ? DLP_REDACTION_PLACEHOLDER : text,
  };
}

/**
 * TypeScript parity implementation of PostgreSQL `public.compute_client_work_progress()`.
 * Computes weighted progress across client-visible milestones (using client-visible subtasks
 * per milestone when present, or milestone status ratio fallback), and falls back to raw
 * visible task ratio when zero visible milestones exist.
 */
export function computeDeterministicHubProgress(
  tasks: ReadonlyArray<{ milestone_id: string; is_client_visible: boolean; status: string }>,
  milestones: ReadonlyArray<
    Pick<ClientWorkMilestone, 'id' | 'status' | 'weight_percent' | 'is_client_visible'>
  >
): number {
  const visibleTasks = tasks.filter((t) => t.is_client_visible);
  const visibleMilestones = milestones.filter(
    (m) => m.is_client_visible !== false && m.id.trim().length > 0
  );

  if (visibleMilestones.length > 0) {
    const defaultWeight = 100 / visibleMilestones.length;
    let totalWeight = 0;
    let weightedDone = 0;

    for (const ms of visibleMilestones) {
      const weight = Math.max(
        0,
        typeof ms.weight_percent === 'number' && Number.isFinite(ms.weight_percent)
          ? ms.weight_percent
          : defaultWeight
      );
      const msTasks = visibleTasks.filter((t) => t.milestone_id === ms.id.trim());
      let ratio = 0;
      if (msTasks.length > 0) {
        const doneInMs = msTasks.filter(
          (t) => t.status === 'client_approved' || t.status === 'completed'
        ).length;
        ratio = doneInMs / msTasks.length;
      } else if (ms.status === 'completed') {
        ratio = 1;
      } else if (ms.status === 'in_progress' || String(ms.status) === 'in_review') {
        ratio = 0.5;
      }

      totalWeight += weight;
      weightedDone += weight * ratio;
    }

    if (totalWeight > 0) {
      return Math.max(0, Math.min(100, Math.round((weightedDone / totalWeight) * 100)));
    }
  }

  if (visibleTasks.length === 0) {
    return 0;
  }

  const doneCount = visibleTasks.filter(
    (t) => t.status === 'client_approved' || t.status === 'completed'
  ).length;
  return Math.max(0, Math.min(100, Math.round((doneCount / visibleTasks.length) * 100)));
}

export const workMemberRoleEnum = z.enum([
  'manager',
  'employee',
  'freelancer',
  'client_primary',
  'client_stakeholder',
]);

export const hubDisciplineTagEnum = z.enum([
  'general',
  'design',
  'development',
  'qa',
  'strategy',
  'ops',
]);

export const workTaskStatusEnum = z.enum([
  'todo',
  'in_progress',
  'in_review',
  'client_approval',
  'revision_requested',
  'client_approved',
  'completed',
]);

export const hubChannelTypeEnum = z.enum([
  'public_project',
  'team_internal',
  'super_admin_client_only',
  'direct_monitored',
]);

export const toggleClientHubSchema = z.object({
  workId: uuidField('Work ID'),
  enabled: z.boolean(),
  dlpClientMode: z.enum(['hard_redact', 'flag_and_alert']).optional(),
  canSeeFullTeamNames: z.boolean().optional(),
});

export const provisionClientHubSeatSchema = z.object({
  workId: uuidField('Work ID'),
  email: z.string().trim().email('Valid client email is required.').max(254),
  fullName: z.string().trim().min(2, 'Client full name is required.').max(120),
  publicDisplayAlias: z.string().trim().min(2).max(80),
  memberRole: z.enum(['client_primary', 'client_stakeholder']),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters.')
    .max(128, 'Password must not exceed 128 characters.'),
  canAccessFinancials: z.boolean().default(false),
  canFileEscalations: z.boolean().default(true),
});

export const revokeHubMemberSchema = z.object({
  workId: uuidField('Work ID'),
  memberId: uuidField('Member ID'),
  reason: z.string().trim().min(3).max(500).optional(),
});

export const issueHubPasswordResetSchema = z.object({
  workId: uuidField('Work ID'),
  userId: uuidField('User ID'),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters.')
    .max(128, 'Password must not exceed 128 characters.'),
});

export const setClientHubPasswordSchema = issueHubPasswordResetSchema;

export const updateClientSeatPermissionsSchema = z.object({
  workId: uuidField('Work ID'),
  memberId: uuidField('Member ID'),
  memberRole: z.enum(['client_primary', 'client_stakeholder']),
  canAccessFinancials: z.boolean(),
  canFileEscalations: z.boolean(),
});

export const reactivateHubMemberSchema = z.object({
  workId: uuidField('Work ID'),
  memberId: uuidField('Member ID'),
});

export const removeDlpWhitelistSchema = z.object({
  workId: uuidField('Work ID'),
  whitelistId: uuidField('Whitelist Entry ID'),
});

export const auditLogFilterSchema = z.object({
  workId: uuidField('Work ID').optional(),
  eventType: z.string().trim().min(1).max(64).optional(),
  limit: z.number().int().min(1).max(200).default(50),
  offset: z.number().int().min(0).max(5000).default(0),
});

export const markChannelReadSchema = z.object({
  workId: uuidField('Work ID'),
  channelId: uuidField('Channel ID'),
});

export const assignWorkMemberSchema = z
  .object({
    workId: uuidField('Work ID'),
    userId: uuidField('User ID'),
    memberRole: workMemberRoleEnum,
    disciplineTag: hubDisciplineTagEnum.nullable().optional(),
    publicDisplayAlias: z.string().trim().min(2).max(80),
    canAccessFinancials: z.boolean().default(false),
    canDirectMessageClient: z.boolean().default(false),
    canFileEscalations: z.boolean().optional(),
    expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    const isClient = val.memberRole === 'client_primary' || val.memberRole === 'client_stakeholder';
    if (!isClient && val.canAccessFinancials) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['canAccessFinancials'],
        message: 'Only client roles may be granted financials channel access.',
      });
    }
    if (!isClient && val.canFileEscalations === true) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['canFileEscalations'],
        message: 'Only client roles may be granted escalation filing permission.',
      });
    }
    if (isClient && val.canDirectMessageClient) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['canDirectMessageClient'],
        message: 'Clients cannot be assigned internal staff DM privilege.',
      });
    }
  })
  .transform((val) => {
    const isClient = val.memberRole === 'client_primary' || val.memberRole === 'client_stakeholder';
    return {
      ...val,
      canFileEscalations: val.canFileEscalations ?? isClient,
    };
  });

export const upsertWorkTaskSchema = z.object({
  taskId: uuidField('Task ID').optional(),
  workId: uuidField('Work ID'),
  milestoneId: z.string().trim().min(1).max(64),
  assigneeId: uuidField('Assignee ID').nullable().optional(),
  title: z.string().trim().min(1).max(200),
  description: z.preprocess(
    emptyToNull,
    z
      .string()
      .refine((v) => utf8ByteLength(v) <= 8000, 'Task description must not exceed 8000 UTF-8 bytes.')
      .nullable()
      .optional()
  ),
  status: workTaskStatusEnum.default('todo'),
  isClientVisible: z.boolean().default(true),
  clientSummary: z.preprocess(emptyToNull, z.string().max(500).nullable().optional()),
  deliverableDriveUrl: z.preprocess(
    emptyToNull,
    z
      .string()
      .refine((val) => parseGoogleDriveUrl(val) !== null, 'Deliverable URL must be a valid Google Drive link.')
      .nullable()
      .optional()
  ),
  brandAssetsMeta: z
    .record(z.string().min(1).max(64), z.string().max(500))
    .refine((obj) => Object.keys(obj).length <= 50, 'Brand assets metadata may contain at most 50 entries.')
    .default({}),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  dueDate: z.preprocess(
    emptyToNull,
    z
      .string()
      .refine(isValidStrictCalendarDate, 'Due date must be a valid YYYY-MM-DD calendar date.')
      .nullable()
      .optional()
  ),
});

export const updateMyDeskTaskStatusSchema = z.object({
  taskId: uuidField('Task ID'),
  workId: uuidField('Work ID'),
  status: z.enum(['todo', 'in_progress', 'in_review', 'client_approval']),
  deliverableDriveUrl: z.preprocess(
    emptyToNull,
    z
      .string()
      .refine((val) => parseGoogleDriveUrl(val) !== null, 'Deliverable URL must be a valid Google Drive link.')
      .nullable()
      .optional()
  ),
});

export const clientRespondDeliverableSchema = z.object({
  taskId: uuidField('Task ID'),
  workId: uuidField('Work ID'),
  decision: z.enum(['client_approved', 'revision_requested']),
  revisionFeedback: z.string().trim().max(2000).nullable().optional(),
}).superRefine((val, ctx) => {
  if (
    val.decision === 'revision_requested' &&
    (!val.revisionFeedback || val.revisionFeedback.trim().length < 5)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['revisionFeedback'],
      message: 'Please provide clear revision feedback (at least 5 characters).',
    });
  }
});

export const addTaskInternalNoteSchema = z.object({
  taskId: uuidField('Task ID'),
  workId: uuidField('Work ID'),
  internalNote: z.string().trim().min(1).max(4000),
});

export const requestVoiceUploadSlotSchema = z.object({
  workId: uuidField('Work ID'),
  channelId: uuidField('Channel ID'),
  filename: z.string().trim().min(1).max(180),
  mimeType: z.enum(HUB_VOICE_MIME_TYPES),
  byteSize: z.number().int().min(12).max(MAX_VOICE_BYTES),
  durationMs: z.number().int().min(MIN_VOICE_DURATION_MS).max(MAX_VOICE_DURATION_MS),
});

export const sendHubMessageSchema = z
  .object({
    workId: uuidField('Work ID'),
    channelId: uuidField('Channel ID'),
    messageKind: z.enum(['text', 'voice_note', 'drive_share', 'system_event', 'milestone_card']),
    body: z
      .string()
      .refine((v) => utf8ByteLength(v) <= 16_000, 'Message body must not exceed 16000 UTF-8 bytes.'),
    parentMessageId: uuidField('Parent Message ID').nullable().optional(),
    quotedMessageId: uuidField('Quoted Message ID').nullable().optional(),
    clientNonce: uuidField('Client Nonce'),
    voiceNote: z
      .object({
        storagePath: z.string().trim().regex(VOICE_STORAGE_PATH_PATTERN),
        mimeType: z.enum(HUB_VOICE_MIME_TYPES),
        byteSize: z.number().int().min(12).max(MAX_VOICE_BYTES),
        durationMs: z.number().int().min(MIN_VOICE_DURATION_MS).max(MAX_VOICE_DURATION_MS),
        waveformPeaks: z.array(z.number().int().min(0).max(100)).length(VOICE_WAVEFORM_BAR_COUNT),
      })
      .nullable()
      .optional(),
    driveUrls: z
      .array(
        z
          .string()
          .trim()
          .max(1000)
          .refine((u) => parseGoogleDriveUrl(u) !== null, 'Each attachment must be a valid Google Drive URL.')
      )
      .max(5)
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (val.messageKind === 'text' && val.body.trim().length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['body'],
        message: 'Text messages cannot be empty or whitespace only.',
      });
    }
    if (val.messageKind === 'voice_note') {
      if (!val.voiceNote) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['voiceNote'],
          message: 'Voice note metadata is required for voice_note messages.',
        });
      } else if (
        !val.voiceNote.storagePath.startsWith(
          `${val.workId.toLowerCase()}/${val.channelId.toLowerCase()}/`
        )
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['voiceNote', 'storagePath'],
          message: 'Voice note storage path must be scoped to the target workId and channelId.',
        });
      }
    }
    if (val.messageKind === 'drive_share' && (!val.driveUrls || val.driveUrls.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['driveUrls'],
        message: 'At least one Google Drive URL is required for drive_share messages.',
      });
    }
    if (val.parentMessageId && val.quotedMessageId && val.parentMessageId === val.quotedMessageId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['quotedMessageId'],
        message: 'A message cannot quote the same parent message it replies to.',
      });
    }
  });

export const toggleReactionSchema = z.object({
  workId: uuidField('Work ID'),
  channelId: uuidField('Channel ID'),
  messageId: uuidField('Message ID'),
  emoji: z.enum(HUB_REACTION_EMOJIS),
});

export const editOrSoftDeleteHubMessageSchema = z.object({
  workId: uuidField('Work ID'),
  channelId: uuidField('Channel ID'),
  messageId: uuidField('Message ID'),
  action: z.enum(['edit', 'soft_delete']),
  body: z
    .string()
    .trim()
    .min(1)
    .refine((v) => utf8ByteLength(v) <= 16_000, 'Edited message body must not exceed 16000 UTF-8 bytes.')
    .optional(),
}).superRefine((val, ctx) => {
  if (val.action === 'edit' && (!val.body || val.body.trim().length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['body'],
      message: 'Edited message body cannot be empty.',
    });
  }
});

export const reclassifyChannelSchema = z.object({
  workId: uuidField('Work ID'),
  channelId: uuidField('Channel ID'),
  channelType: z.enum(['public_project', 'team_internal', 'super_admin_client_only']),
  name: z.string().trim().min(1).max(80).optional(),
});

export const createMonitoredDirectThreadSchema = z.object({
  workId: uuidField('Work ID'),
  targetUserId: uuidField('Target User ID'),
});

export const interveneAsManagerSchema = z.object({
  workId: uuidField('Work ID'),
  channelId: uuidField('Channel ID'),
  body: z.string().trim().min(1).max(4000),
  clientNonce: uuidField('Client Nonce'),
});

export const createHubEscalationSchema = z
  .object({
    workId: uuidField('Work ID'),
    channelId: uuidField('Channel ID').nullable().optional(),
    messageId: uuidField('Message ID').nullable().optional(),
    category: z.enum([
      'delivery_delay',
      'quality_concern',
      'access_issue',
      'billing_dispute',
      'manager_complaint',
      'other',
    ]),
    severity: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
    subject: z.string().trim().min(4).max(180),
    description: z.string().trim().min(10).max(5000),
  })
  .superRefine((val, ctx) => {
    if (val.messageId && !val.channelId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['channelId'],
        message: 'channelId is required when referencing a specific messageId.',
      });
    }
  });

export const updateEscalationStatusSchema = z.object({
  escalationId: uuidField('Escalation ID'),
  workId: uuidField('Work ID'),
  status: z.enum([
    'acknowledged',
    'in_remediation',
    'pending_verification',
    'reopened',
    'super_admin_locked',
    'resolved',
  ]),
  assignedTo: uuidField('Assigned To').nullable().optional(),
  resolutionSummary: z.string().trim().max(3000).nullable().optional(),
});
