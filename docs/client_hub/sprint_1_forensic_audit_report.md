# Client Hub Sprint 1 — Forensic CTO Audit Report

- **PR:** `#136` (`client-hub-sprint-1/core-schema-tasks-rls` -> `client-hub`)
- **PRD Reference:** `docs/client_hub/marca_ubi_client_hub_master_prd.md`
- **Audit Status:** Round 3 Remediated & Verified (`0 CRITICAL / 0 HIGH / 0 MEDIUM remaining`)

---

## Round 1 Audit Findings & Remediations
All 4 CRITICAL, 4 HIGH, and 8 MEDIUM TypeScript/Validator findings (`c5ebef2f`) plus all 4 CRITICAL, 5 HIGH, and 5 MEDIUM SQL/RLS findings (`3aef8643`) were remediated in commit `219e18d`.

---

## Round 2 Audit Findings & Remediations

### SQL & RLS (`7d954e36` — `0 CRITICAL / 4 HIGH / 5 MEDIUM`)
1. **[HIGH-1] Client `created_at` Spoofing on `hub_messages` `INSERT`** -> **REMEDIATED:** `hub_messages_before_insert_guard()` now stamps `NEW.created_at := timezone('utc'::text, now())` and `NEW.updated_at := NEW.created_at` for `authenticated`/`anon` callers.
2. **[HIGH-2] Layer-3 SQL DLP `\b` Backspace Regex Bug & Evasion Gaps** -> **REMEDIATED:** Replaced `\b` with PostgreSQL `\y` word boundaries, added `normalize(p_text, NFKC)`, collapsed spaced `@`/`.`, added spelled-digit normalization, and bounded currency exemptions to 9 digits (`<= $999,999,999`) so ISO dates (`2026-12-15`) and `PRJ-1001` pass while obfuscated contacts are blocked.
3. **[HIGH-3] `hub_task_internal_notes` `FOR ALL` Contributor Overwrite/Delete** -> **REMEDIATED:** Split into explicit `SELECT`, `INSERT`, `UPDATE`, and `DELETE` policies; restricted `UPDATE`/`DELETE` to `is_super_admin()`, `is_active_work_manager(work_id)`, or `author_id = auth.uid()`.
4. **[HIGH-4] 800 MiB Storage Quota `storage.objects` Size Check** -> **REMEDIATED:** Hardened `hub_media_insert_policy` on `storage.objects` to enforce `(metadata->>'size')::bigint BETWEEN 1 AND su.byte_size`.
5. **[MEDIUM-1] Manager `dlp_flagged = false` Tamper Bypass** -> **REMEDIATED:** Restricted `dlp_flagged` `true -> false` clearing strictly to `is_super_admin()`, and logged `'moderator_action'` when `v_uid IS DISTINCT FROM OLD.sender_id`.
6. **[MEDIUM-2] Custom GUC `marca.internal_progress_sync` & `dlp_client_mode` on `INSERT`** -> **REMEDIATED:** Replaced custom GUC with `pg_trigger_depth() <= 1` in `guard_client_works_hub_toggle()`, and locked `dlp_client_mode := 'flag_and_alert'` for non-super-admin `INSERT`s.
7. **[MEDIUM-3] `hub_escalations` Manager `UPDATE` Assignee & State Transition Locks** -> **REMEDIATED:** Validated `assigned_to` against active internal staff `work_members`, blocked reverting `'resolved'` or setting `'super_admin_locked'`, and locked `acknowledged_at`/`resolved_at`/`resolved_by`.
8. **[MEDIUM-4] `#financials` Read-Receipt / Mute Update Blocked** -> **REMEDIATED:** Guarded `guard_channel_member_privilege()` enrollment check so existing authorized members can update `last_read_at` and `muted` without triggering `42501`.
9. **[MEDIUM-5] Soft-Deleted Message Attachment Visibility & Drive 15m/DLP Locks** -> **REMEDIATED:** Filtered `hub_message_reactions`, `hub_voice_notes`, and `hub_drive_links` `SELECT` policies by parent `hub_messages.deleted_at IS NULL`, required `can_write_hub_channel()` for non-null `channel_id` writes, and added 15m/DLP locks to `guard_hub_drive_links_immutable()`.
10. **[LOW-1..3]** -> **REMEDIATED:** Server-stamped `invited_by`/`revoked_at`/`revoked_by` in `work_members`, locked `client_approved_by`/`client_approved_at` in `guard_work_task_role_mutations()`, and protected `'design'`/`'development'` slugs + DM active-member validation in `guard_financials_channel_privilege()`.

### TypeScript, Validators & DLP Hardening
1. **`scanHubTextForDlp()` Evasion & Currency Cap** -> **REMEDIATED:** Added Telegram `+` invite support (`t.me/+...`), stripped `\u034F` CGJ and `\u2066-\u2069` bidi isolates, added `,`/`_` digit separators, and capped formatted currency exemptions at 9 digits (`<= $999,999,999`).
2. **`verifyAudioMagicBytes()` Extended Polyglot Scan** -> **REMEDIATED:** Expanded polyglot HTML/SVG/XML/comment scan window from 64 bytes to 256 bytes.
3. **Zod Schema Hardening** -> **REMEDIATED:** Enforced client-only `canFileEscalations` in `assignWorkMemberSchema`, UTF-8 `<= 16_000` byte cap in `editOrSoftDeleteHubMessageSchema`, case-insensitive UUID prefix matching in `sendHubMessageSchema`, and shared `milestonesListSchema` duplicate-ID rejection across `createClientWorkSchema` and `upsertWorkMilestonesSchema`.

---

## Round 3 Verification & Final Remediations (`81a37c92`)
- **TypeScript, Validators & DLP:** Confirmed `0 CRITICAL / 0 HIGH / 0 MEDIUM remaining` across `src/types/client-hub.ts`, `src/app/lib/client-hub-schemas.ts`, `src/app/lib/client-works-schemas.ts`, and `tests/unit/hub-progress-and-schemas.test.ts`.
- **[HIGH] Layer-3 SQL DLP Parity (`sql_dlp_contains_contact_info()`):** Added `\u034F` + `\u2060-\u2069` stripping, non-overlapping spaced-dot collapse (`(?=[a-z0-9])`), mixed digit+word detection (`word_hits >= 1 AND digit_hits >= 4`), Telegram `+` invite matching, and `,`/`_` phone separators.
- **[MEDIUM] `hub_drive_links` `DELETE` & `INSERT` Locks:** Extended `trg_guard_hub_drive_links_immutable` to `BEFORE UPDATE OR DELETE` enforcing parent message `deleted_at`/`dlp_flagged`/15m window locks, and required `m.deleted_at IS NULL AND m.dlp_flagged = false` in `hub_drive_links_insert_policy`.

## Final Post-Remediation Verification Gate
- `npx tsx scripts/verify-hub-sprint-1.ts`: **PASS** (`8/8` unit tests, `11/11` Hub + CRM RLS matrix tests, `0` TypeScript errors, `0` ESLint warnings, `16/16` Hub tables RLS enabled, `12` SQL functions pinned & `anon` revoked, `storage.objects` `4` `hub_*` policies active).
- `npm run test:rls`: **PASS** (`34 passed, 0 failed, 1 pre-existing skipped` in `tests/database/*.test.ts`).
- `npm run build`: **PASS** (`51/51` static pages).
