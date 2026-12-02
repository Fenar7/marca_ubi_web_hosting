/**
 * @file hub-progress-and-schemas.test.ts
 * @description Sprint 1 unit suite verifying deterministic progress calculation parity,
 *              Google Drive URL parsing, audio binary magic-byte checks, anti-bypass DLP
 *              normalization + whitelist/domain exemptions, and all 18 Hub Zod schemas.
 * @module tests/unit/hub-progress-and-schemas
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addTaskInternalNoteSchema,
  assignWorkMemberSchema,
  clientRespondDeliverableSchema,
  computeDeterministicHubProgress,
  createHubEscalationSchema,
  createMonitoredDirectThreadSchema,
  DLP_REDACTION_PLACEHOLDER,
  editOrSoftDeleteHubMessageSchema,
  HUB_REACTION_EMOJIS,
  interveneAsManagerSchema,
  isSafeHttpUrl,
  issueHubPasswordResetSchema,
  MAX_VOICE_BYTES,
  parseGoogleDriveUrl,
  provisionClientHubSeatSchema,
  reclassifyChannelSchema,
  requestVoiceUploadSlotSchema,
  revokeHubMemberSchema,
  scanHubTextForDlp,
  sendHubMessageSchema,
  toggleClientHubSchema,
  toggleReactionSchema,
  updateEscalationStatusSchema,
  updateMyDeskTaskStatusSchema,
  upsertWorkTaskSchema,
  verifyAudioMagicBytes,
  VOICE_WAVEFORM_BAR_COUNT,
} from '@/app/lib/client-hub-schemas';
import { workMilestoneItemSchema } from '@/app/lib/client-works-schemas';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';

describe('Client Hub Sprint 1: Progress, Validators, Drive Parser, Magic Bytes & DLP', () => {
  describe('1. computeDeterministicHubProgress() & Milestone Schema Compatibility', () => {
    it('matches weighted milestone and client-visible subtask math and ignores internal tasks', () => {
      const milestones = [
        { id: 'm1', status: 'completed' as const, weight_percent: 40, is_client_visible: true },
        { id: 'm2', status: 'in_progress' as const, weight_percent: 60, is_client_visible: true },
        { id: 'm3-hidden', status: 'pending' as const, weight_percent: 100, is_client_visible: false },
      ];
      const tasks = [
        { milestone_id: 'm1', is_client_visible: true, status: 'client_approved' },
        { milestone_id: 'm1', is_client_visible: true, status: 'completed' },
        { milestone_id: 'm2', is_client_visible: true, status: 'completed' },
        { milestone_id: 'm2', is_client_visible: true, status: 'in_progress' },
        { milestone_id: 'm2', is_client_visible: false, status: 'todo' },
      ];
      // m1 = 100% * 40 = 40; m2 = 50% (1 of 2 visible done) * 60 = 30 => 70%
      assert.equal(computeDeterministicHubProgress(tasks, milestones), 70);
    });

    it('falls back cleanly to milestone status ratios and raw task ratios when milestones are empty', () => {
      assert.equal(
        computeDeterministicHubProgress([], [
          { id: 'm1', status: 'completed', is_client_visible: true },
          { id: 'm2', status: 'in_progress', is_client_visible: true },
        ]),
        75
      );
      assert.equal(
        computeDeterministicHubProgress(
          [
            { milestone_id: 'm1', is_client_visible: true, status: 'completed' },
            { milestone_id: 'm1', is_client_visible: true, status: 'todo' },
          ],
          []
        ),
        50
      );
      assert.equal(computeDeterministicHubProgress([], []), 0);
    });

    it('preserves is_client_visible and weight_percent on workMilestoneItemSchema', () => {
      const parsed = workMilestoneItemSchema.parse({
        id: 'm1',
        title: 'Design System Sprint',
        status: 'in_progress',
        is_client_visible: false,
        weight_percent: 35,
      });
      assert.equal(parsed.is_client_visible, false);
      assert.equal(parsed.weight_percent, 35);
    });
  });

  describe('2. isSafeHttpUrl() & parseGoogleDriveUrl()', () => {
    it('rejects unsafe protocols, credentials, and control characters', () => {
      assert.equal(isSafeHttpUrl('https://marcaubi.com/brief'), true);
      assert.equal(isSafeHttpUrl('http://localhost:3000/hub'), true);
      assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
      assert.equal(isSafeHttpUrl('data:text/html,<svg/>'), false);
      assert.equal(isSafeHttpUrl('https://user:pass@drive.google.com/file/d/1234567890'), false);
      assert.equal(isSafeHttpUrl('https://drive.google.com/file/d/1234567890\n'), false);
    });

    it('normalizes all 5 Google Drive/Docs/Sheets/Slides/Folder formats and preserves resourcekey', () => {
      const fileId = '1AbCdEfGhIjKlMnOpQrStUvWxYz';
      const doc = parseGoogleDriveUrl(`https://docs.google.com/document/d/${fileId}/edit?usp=sharing`);
      assert.equal(doc?.resource_type, 'document');
      assert.equal(doc?.preview_embed_url, `https://docs.google.com/document/d/${fileId}/preview`);

      const sheet = parseGoogleDriveUrl(`https://docs.google.com/spreadsheets/d/${fileId}/edit#gid=0`);
      assert.equal(sheet?.resource_type, 'spreadsheet');
      assert.equal(sheet?.preview_embed_url, `https://docs.google.com/spreadsheets/d/${fileId}/preview`);

      const slide = parseGoogleDriveUrl(`https://docs.google.com/presentation/d/${fileId}/edit`);
      assert.equal(slide?.resource_type, 'presentation');
      assert.equal(slide?.preview_embed_url, `https://docs.google.com/presentation/d/${fileId}/embed`);

      const folder = parseGoogleDriveUrl(
        `https://drive.google.com/drive/folders/${fileId}?resourcekey=0-AbCdEfGh123`
      );
      assert.equal(folder?.resource_type, 'folder');
      assert.equal(folder?.resource_key, '0-AbCdEfGh123');
      assert.equal(
        folder?.preview_embed_url,
        `https://drive.google.com/embeddedfolderview?id=${fileId}&resourcekey=0-AbCdEfGh123`
      );

      const openFile = parseGoogleDriveUrl(`https://drive.google.com/open?id=${fileId}`);
      assert.equal(openFile?.resource_type, 'file');
      assert.equal(openFile?.preview_embed_url, `https://drive.google.com/file/d/${fileId}/preview`);

      const multiAccountDoc = parseGoogleDriveUrl(`https://docs.google.com/document/u/1/d/${fileId}/edit`);
      assert.equal(multiAccountDoc?.resource_type, 'document');
      assert.equal(parseGoogleDriveUrl(`https://drive.google.com:8443/file/d/${fileId}/view`), null);
      assert.equal(parseGoogleDriveUrl(`https://evil.com/file/d/${fileId}/view`), null);
      assert.equal(parseGoogleDriveUrl(`http://drive.google.com/file/d/${fileId}/view`), null);
    });
  });

  describe('3. verifyAudioMagicBytes()', () => {
    it('accepts valid mp4, webm, and ogg headers and blocks polyglot/malformed binaries', () => {
      const mp4 = new Uint8Array([
        0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20,
        0, 0, 0, 0, 0x4d, 0x34, 0x41, 0x20, 0x6d, 0x70, 0x34, 0x32,
      ]);
      const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81]);
      const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0x00, 0x02, 0, 0, 0, 0, 0, 0]);
      const svgPolyglot = new Uint8Array(Buffer.from('<svg onload=alert(1)></svg>', 'utf8'));
      const htmlPolyglot = new Uint8Array(Buffer.from('<html><script>alert(1)</script></html>', 'utf8'));
      const commentFtypPolyglot = new Uint8Array(Buffer.from('<!--ftypM4A --><script>alert(1)</script>', 'utf8'));
      const badBrandMp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x3c, 0x62, 0x6f, 0x64]);

      assert.equal(verifyAudioMagicBytes(mp4, 'audio/mp4'), true);
      assert.equal(verifyAudioMagicBytes(webm, 'audio/webm'), true);
      assert.equal(verifyAudioMagicBytes(webm, 'audio/webm;codecs=opus'), true);
      assert.equal(verifyAudioMagicBytes(ogg, 'audio/ogg;codecs=opus'), true);
      assert.equal(verifyAudioMagicBytes(mp4, 'audio/webm'), false);
      assert.equal(verifyAudioMagicBytes(svgPolyglot, 'audio/mp4'), false);
      assert.equal(verifyAudioMagicBytes(htmlPolyglot, 'audio/webm'), false);
      assert.equal(verifyAudioMagicBytes(commentFtypPolyglot, 'audio/mp4'), false);
      const paddedPolyglot = new Uint8Array(128);
      paddedPolyglot.set([0, 0, 0, 80, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20], 0);
      paddedPolyglot.set(Buffer.from('<script>alert(1)</script>'), 80);
      assert.equal(verifyAudioMagicBytes(paddedPolyglot, 'audio/mp4'), false);
      assert.equal(verifyAudioMagicBytes(badBrandMp4, 'audio/mp4'), false);
      assert.equal(verifyAudioMagicBytes(new Uint8Array([1, 2, 3]), 'audio/mp4'), false);
    });
  });

  describe('4. scanHubTextForDlp()', () => {
    it('catches obfuscated phones, emails, messaging handles and exempts safe codes/dates/currency/whitelist', () => {
      const obfuscatedPhone = scanHubTextForDlp('Call me at 9\u200B8 7 6 5 4 3 2 1 0');
      assert.equal(obfuscatedPhone.flagged, true);
      assert.equal(obfuscatedPhone.sanitizedBody, DLP_REDACTION_PLACEHOLDER);

      const spelledPhone = scanHubTextForDlp('Ping nine eight seven six five four three two');
      assert.equal(spelledPhone.flagged, true);

      const obfuscatedEmail = scanHubTextForDlp('Mail john [at] gmail [dot] com');
      assert.equal(obfuscatedEmail.flagged, true);
      assert.equal(obfuscatedEmail.incidentType, 'obfuscated_contact');

      const whatsapp = scanHubTextForDlp('Join https://wa.me/971501234567');
      assert.equal(whatsapp.flagged, true);
      assert.equal(whatsapp.incidentType, 'whatsapp_link');

      const safeDomainMessage = scanHubTextForDlp(
        'Deliverable PRJ-1001 milestone due 2026-12-15 budget ₹50,000 and ESC-1002 resolved.'
      );
      assert.equal(safeDomainMessage.flagged, false);

      const whitelisted = scanHubTextForDlp(
        'Footer copy email is support@clientbrand.com',
        ['support@clientbrand.com']
      );
      assert.equal(whitelisted.flagged, false);

      // Forensic anti-bypass checks (partial redaction, prefix bypass, whitelist splitting, mixed words, 16+ digits)
      const mixedLeak = scanHubTextForDlp('Join https://wa.me/971501234567 and email leak@gmail.com or 9876543210');
      assert.equal(mixedLeak.flagged, true);
      assert.equal(mixedLeak.sanitizedBody, DLP_REDACTION_PLACEHOLDER);

      assert.equal(scanHubTextForDlp('Pay $9876543210 today').flagged, true);
      assert.equal(scanHubTextForDlp('Code PRJ-9876543210 call me').flagged, true);
      assert.equal(scanHubTextForDlp('Mail john@gmaacme.comil.com', ['acme.com']).flagged, true);
      assert.equal(scanHubTextForDlp('Ping wa [dot] me / 971501234567').flagged, true);
      assert.equal(scanHubTextForDlp('Reach 9876 five four three 210').flagged, true);
      assert.equal(scanHubTextForDlp('Call 9876543210 123456').flagged, true);
      assert.equal(scanHubTextForDlp('Mail john @ gmail . com').flagged, true);
      assert.equal(scanHubTextForDlp('Join https://t.me/+AbCdEfGhIjKlMnO').flagged, true);
      assert.equal(scanHubTextForDlp('Call 9,8,7,6,5,4,3,2,1,0').flagged, true);
      assert.equal(scanHubTextForDlp('Call 9_8_7_6_5_4_3_2_1_0').flagged, true);
      assert.equal(scanHubTextForDlp('Call 98765\u206643210').flagged, true);
      assert.equal(scanHubTextForDlp('Mail john\u034F@gmail.com').flagged, true);
      assert.equal(scanHubTextForDlp('Budget $9,876,543,210').flagged, true);
    });
  });

  describe('5. All 18 Action Input Zod Schemas', () => {
    it('validates canonical payloads and enforces boundary invariants', () => {
      assert.equal(toggleClientHubSchema.safeParse({ workId: UUID_1, enabled: true }).success, true);
      assert.equal(
        provisionClientHubSeatSchema.safeParse({
          workId: UUID_1,
          email: 'ceo@acme.com',
          fullName: 'Jane Doe',
          publicDisplayAlias: 'Jane · Acme',
          memberRole: 'client_primary',
        }).success,
        true
      );
      assert.equal(revokeHubMemberSchema.safeParse({ workId: UUID_1, memberId: UUID_2 }).success, true);
      assert.equal(issueHubPasswordResetSchema.safeParse({ workId: UUID_1, userId: UUID_2 }).success, true);
      assert.equal(
        assignWorkMemberSchema.safeParse({
          workId: UUID_1,
          userId: UUID_2,
          memberRole: 'freelancer',
          disciplineTag: 'design',
          publicDisplayAlias: 'Alex · Design',
        }).success,
        true
      );
      assert.equal(
        upsertWorkTaskSchema.safeParse({
          workId: UUID_1,
          milestoneId: 'm1',
          title: 'Hero Mockups',
          deliverableDriveUrl: 'https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/edit',
        }).success,
        true
      );
      assert.equal(
        updateMyDeskTaskStatusSchema.safeParse({
          taskId: UUID_1,
          workId: UUID_2,
          status: 'client_approval',
        }).success,
        true
      );
      assert.equal(
        clientRespondDeliverableSchema.safeParse({
          taskId: UUID_1,
          workId: UUID_2,
          decision: 'revision_requested',
          revisionFeedback: 'ok',
        }).success,
        false
      );
      assert.equal(
        addTaskInternalNoteSchema.safeParse({
          taskId: UUID_1,
          workId: UUID_2,
          internalNote: 'Margin note stays internal.',
        }).success,
        true
      );
      assert.equal(
        requestVoiceUploadSlotSchema.safeParse({
          workId: UUID_1,
          channelId: UUID_2,
          filename: 'voice.webm',
          mimeType: 'audio/webm',
          byteSize: MAX_VOICE_BYTES + 1,
          durationMs: 2000,
        }).success,
        false
      );
      assert.equal(
        sendHubMessageSchema.safeParse({
          workId: UUID_1,
          channelId: UUID_2,
          messageKind: 'voice_note',
          body: '',
          clientNonce: UUID_3,
          voiceNote: {
            storagePath: `${UUID_1}/${UUID_2}/${UUID_3}.webm`,
            mimeType: 'audio/webm',
            byteSize: 4096,
            durationMs: 2500,
            waveformPeaks: Array.from({ length: VOICE_WAVEFORM_BAR_COUNT }, () => 40),
          },
        }).success,
        true
      );
      assert.equal(
        toggleReactionSchema.safeParse({
          workId: UUID_1,
          channelId: UUID_2,
          messageId: UUID_3,
          emoji: HUB_REACTION_EMOJIS[0],
        }).success,
        true
      );
      assert.equal(
        editOrSoftDeleteHubMessageSchema.safeParse({
          workId: UUID_1,
          channelId: UUID_2,
          messageId: UUID_3,
          action: 'edit',
        }).success,
        false
      );
      assert.equal(
        reclassifyChannelSchema.safeParse({
          workId: UUID_1,
          channelId: UUID_2,
          channelType: 'team_internal',
        }).success,
        true
      );
      assert.equal(
        createMonitoredDirectThreadSchema.safeParse({ workId: UUID_1, targetUserId: UUID_2 }).success,
        true
      );
      assert.equal(
        interveneAsManagerSchema.safeParse({
          workId: UUID_1,
          channelId: UUID_2,
          body: 'Joining thread for QA alignment.',
          clientNonce: UUID_3,
        }).success,
        true
      );
      assert.equal(
        createHubEscalationSchema.safeParse({
          workId: UUID_1,
          category: 'manager_complaint',
          subject: 'Response SLA concern',
          description: 'Deliverable review has been stalled for 48 hours.',
        }).success,
        true
      );
      assert.equal(
        updateEscalationStatusSchema.safeParse({
          escalationId: UUID_1,
          workId: UUID_2,
          status: 'resolved',
        }).success,
        true
      );
    });
  });
});
