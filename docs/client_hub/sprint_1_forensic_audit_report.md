# Client Hub Sprint 1 — Forensic CTO Audit Report

- **PR:** `#136` (`client-hub-sprint-1/core-schema-tasks-rls` -> `client-hub`)
- **PRD Reference:** `docs/client_hub/marca_ubi_client_hub_master_prd.md`
- **Audit Status:** Round 1 Remediated — Pending Round 2 Independent Re-Audit Verification

---

## Round 1 Audit Findings & Remediations

### TypeScript & Validators (`c5ebef2f`)
1. **[CRITICAL] `scanHubTextForDlp()` Partial-Redaction PII Leak** -> **REMEDIATED:** Unconditionally returns `DLP_REDACTION_PLACEHOLDER` whenever `matchedPatterns.length > 0`.
2. **[CRITICAL] `scanHubTextForDlp()` `EXEMPT_LITERAL_PATTERNS` Prefix Bypass (`$9876543210`, `PRJ-9876543210`)** -> **REMEDIATED:** Bounded ID regex to `{1,6}(?!\d)` and currency regex to comma-grouped or `<= 6` contiguous digits.
3. **[CRITICAL] `scanHubTextForDlp()` Whitelist Substring Splitting (`john@gmaacme.comil.com`)** -> **REMEDIATED:** Removed pre-scan whitelist stripping; matches are now extracted first and filtered strictly against exact/domain whitelist entries.
4. **[CRITICAL] `verifyAudioMagicBytes()` `audio/mp4` Polyglot & Node-only `Buffer`** -> **REMEDIATED:** Replaced `Buffer` with `TextDecoder('latin1')`, blocked HTML/SVG/XML/comment markers, enforced ISO BMFF `boxSize` (`12..128`, `<= byteLength`) and known audio major brands (`M4A `, `mp41`, `mp42`, `isom`, `iso2`, `iso5`, `iso6`, `qt  `).
5. **[HIGH] DLP Evasion Vectors (Spaced `@`/`.`, `<at>`, `_at_`, `(a)`, `wa [dot] me / ...`, mixed word-digits, 16+ digits)** -> **REMEDIATED:** Hardened normalization, handle slash spacing, mixed word-digit conversion, and sliding digit detection (`>= 7` digits).
6. **[HIGH] Voice MIME Type & Storage Path Mismatch** -> **REMEDIATED:** Added all 6 codec-qualified MIME types (`HUB_VOICE_MIME_TYPES`), strict lowercase UUID storage regex + `.mp4` extension, and `125_000`ms ceiling parity.
7. **[HIGH] `HubMessageItem.sender_id` Nullability Mismatch** -> **REMEDIATED:** Typed `sender_id: string | null` and narrowed `sender_role_snapshot`.
8. **[HIGH] `optionalHttpUrlSchema` Credentials/Control Char Bypass** -> **REMEDIATED:** Delegated to `isSafeHttpUrl` in `src/app/lib/client-works-schemas.ts`.
9. **[MEDIUM] Progress Drift (`in_review`) & Duplicate Milestone IDs** -> **REMEDIATED:** Added `'in_review'` (`0.5`) in `computeDeterministicHubProgress()` and duplicate milestone `id` check in `upsertWorkMilestonesSchema`.
10. **[MEDIUM] `sendHubMessageSchema` Cross-Field & UTF-8 Byte-Length Gaps** -> **REMEDIATED:** Enforced kind-specific payloads, `parseGoogleDriveUrl`, `${workId}/${channelId}/` prefix, `parentMessageId !== quotedMessageId`, and UTF-8 `TextEncoder` byte limits (`16_000` / `8_000`).
11. **[MEDIUM] `upsertWorkTaskSchema` Calendar Date, `brandAssetsMeta` Cap & Empty Drive URL** -> **REMEDIATED:** Added strict calendar validation, max 50 keys, and `emptyToNull`.
12. **[MEDIUM] `isValidCalendarDate()` Rollover & Unvalidated `completed_at`** -> **REMEDIATED:** Enforced `ISO_DATETIME_PREFIX_PATTERN` + strict calendar verification in `client-works-schemas.ts`.
13. **[MEDIUM] `createHubEscalationSchema` `messageId` -> `channelId` Pair** -> **REMEDIATED:** Added `.superRefine` requiring `channelId` when `messageId` is set.
14. **[MEDIUM] `assignWorkMemberSchema` Role/Flag Contradictions** -> **REMEDIATED:** Added `.superRefine` matching `work_members` SQL CHECK invariants.
15. **[MEDIUM] TypeScript Interface Drift (`HubProjectSafe`, `HubChannelItem`, `HubEscalationItem`, `HubRealtimeBroadcastEvent`)** -> **REMEDIATED:** Added missing SQL columns and `'project_updated'` broadcast type in `src/types/client-hub.ts`.
16. **[MEDIUM] `parseGoogleDriveUrl()` `/u/<n>/` Multi-Account & Port Check** -> **REMEDIATED:** Rejected non-empty `parsed.port` and supported `(?:\/u\/\d+)?` across Docs, Sheets, Slides, and File routes.

### SQL & RLS (`3aef8643`)
1. **[CRITICAL C-1] Direct PostgREST `INSERT` Bypassing DLP & Spoofing Sender/System Banners/Pins** -> **REMEDIATED:** `hub_messages_before_insert_guard()` now authoritatively derives `sender_role_snapshot` and `sender_display_snapshot` from `work_members`/`profiles`, blocks `system_event`/`milestone_card` and resets `is_pinned`/thread counters/timestamps for non-managers, and enforces Layer-3 `sql_dlp_contains_contact_info()` on direct `authenticated` writes.
2. **[CRITICAL C-2] 800 MiB Quota Bypass via 1-Byte Reservation + `byte_size` Overwrite** -> **REMEDIATED:** `commit_hub_media_slot_on_voice_note()` acquires `pg_advisory_xact_lock`, verifies active unexpired reservation owned by `uploader_id`, and rejects `NEW.byte_size > v_reserved_bytes` (`23514`).
3. **[CRITICAL C-3] Cross-Project Task Move, Unassigned Contributor Mutation & Forged `client_approved` `INSERT`** -> **REMEDIATED:** `guard_work_task_role_mutations()` fires `BEFORE INSERT OR UPDATE`, unconditionally blocks `work_id` reassignment, verifies `OLD.assignee_id = v_uid` for contributors, blocks forged `client_approved` on `INSERT`, and `work_tasks_update_policy` restricts `client_approval` branch to active client roles.
4. **[CRITICAL C-4] Soft-Deleted & Moderator-Deleted Body Leaks via `hub_message_revisions`** -> **REMEDIATED:** `hub_message_revisions_select_policy` restricts non-managers to `revision_reason NOT IN ('dlp_redaction', 'moderator_action', 'soft_delete')` with parent `hub_messages` `deleted_at IS NULL AND dlp_flagged = false` (avoiding `42P17` self-recursion).
5. **[HIGH H-1] Hidden Task Drive Links Leaked via `hub_drive_links`** -> **REMEDIATED:** Restricted `hub_drive_links_select_policy`/`insert_policy` to visible tasks for clients and verified message ownership, plus `trg_guard_hub_drive_links_immutable` on `UPDATE`.
6. **[HIGH H-2] `hub_escalations` SLA/Timestamp Forgery, Skipping Client Verification & Blind Channel Oracle** -> **REMEDIATED:** Server-stamped `escalation_code`, `created_at`, `sla_due_at`, and resolution fields; locked `severity`/`channel_id`/`message_id`; blocked managers from jumping directly to `resolved` or altering `sla_due_at`; restricted `hub_escalations_insert_policy` to readable `channel_id`.
7. **[HIGH H-3] Manager DM Participant Hijack & Default Slug Rename** -> **REMEDIATED:** `guard_financials_channel_privilege()` locks `dm_participant_a`, `dm_participant_b`, `created_by`, and default/`direct_monitored` slugs for non-super-admins.
8. **[HIGH H-4] `hub_voice_notes` Attached to Another User's Message** -> **REMEDIATED:** `hub_voice_notes_insert_policy` verifies ownership, `message_kind = 'voice_note'`, and `deleted_at IS NULL` on `hub_messages`.
9. **[HIGH H-5] Silent `insufficient_privilege` Visibility** -> **REMEDIATED:** `scripts/verify-hub-sprint-1.ts` explicitly inspects and logs `pg_policies` counts on `storage.objects` (`4 active`) and `realtime.messages` (`[WARN]` when dev runner lacks `supabase_realtime_admin`).
10. **[MEDIUM M-1..M-4]** -> **REMEDIATED:** Locked `client_progress_percent`/`hub_enabled_at`/`hub_enabled_by` on `client_works`; blocked contributor un-approval & manager `client_approved` spoofing; tightened `realtime.messages` and `storage.objects` UUID `CASE` casts; server-stamped `deleted_at` and DLP `reviewed_by`/`reviewed_at` + revoked `INSERT` on `hub_dlp_incidents`; added `soft_delete_hub_message(UUID)` RPC.
11. **[MEDIUM M-5 & LOW 17-19]** -> **REMEDIATED:** Expanded `tests/unit/hub-progress-and-schemas.test.ts`, `tests/rls/hub-core-isolation.test.ts` (10 serialized PostgreSQL test cases including `salesExec` and Round-1 exploit proofs), and `scripts/verify-hub-sprint-1.ts` (`@ts-ignore` and `!== 'viewer'` checks).

---

## Round 1 Post-Remediation Verification Gate
- `npx tsx scripts/verify-hub-sprint-1.ts`: **PASS** (`8/8` unit tests, `10/10` Hub + CRM RLS matrix tests, `0` TypeScript errors, `0` ESLint warnings, `16/16` Hub tables RLS enabled, `12` SQL functions pinned & `anon` revoked, `storage.objects` `4` `hub_*` policies active).
- `npm run test:rls`: **PASS** (`33 passed, 0 failed, 1 pre-existing skipped` in `tests/database/*.test.ts`).
- `npm run build`: **PASS** (`51/51` static pages).
