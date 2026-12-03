# Client Hub Sprint 1: Core Relational Schema, Safe Projections & RLS Engine

## Summary
Implements the full PostgreSQL relational foundation, sanitized projections, Row Level Security (RLS) policy engine, tamper-proof triggers, deterministic progress calculation, private Realtime broadcasts, 800 MiB storage quota locking, and pure-TypeScript contracts/validators for the Marca Ubi Client Hub.

## Deliverables
### PostgreSQL Migrations (`supabase/migrations/`)
- `20261202000002_client_hub_projects_safe_members_tasks.sql`: Extends `client_works` with Hub activation metadata and `dlp_client_mode`, locks `client_progress_percent` against manual spoofing, creates `hub_projects_safe` (stripping commercial/CRM fields) with sync triggers + backfill, `work_members`, `work_tasks` (role-based field locks on `INSERT`/`UPDATE`, cross-project move block, contributor assignment lock), `hub_task_internal_notes`, and `compute_client_work_progress()`.
- `20261202000003_client_hub_channels_messages_threads.sql`: Creates `are_valid_waveform_peaks()`, `sql_dlp_contains_contact_info()`, `hub_channels` (DM participant & default slug immutability), `hub_channel_members` (`'deny'` bypass lock), `hub_messages` (authoritative sender snapshot derivation, Layer-3 SQL DLP guard, 15-minute edit lock, `dlp_flagged` tamper lock, `FOR SHARE` TOCTOU thread lock, `REVOKE DELETE`), `hub_message_revisions`, `hub_message_reactions`, `hub_voice_notes` (`audio/ogg` & codec-qualified MIME support), `hub_drive_links` (immutable linkage trigger), and `get_hub_channel_feed()`.
- `20261202000004_client_hub_dlp_escalations_quota_audit.sql`: Creates `hub_audit_logs`, `hub_dlp_whitelist`, `hub_dlp_incidents` (forensic evidence & review timestamp immutability), `escalation_code_seq` + `hub_escalations` (`manager_complaint` isolation, server-stamped SLA/resolution transitions), `hub_storage_usage` + `reserve_hub_media_slot()` / `commit_hub_media_slot_on_voice_note()` advisory locks (preventing 1-byte reservation bypasses & enforcing 800 MiB / 2.5 MiB caps), `sweep_stale_hub_media_reservations()`, and `hub_keepalive_ping()`.
- `20261202000005_client_hub_rls_realtime_storage_rpcs.sql`: Defines non-recursive security-definer access helpers (`can_access_hub_project`, `is_active_work_manager`, `is_active_work_staff`, `can_read_hub_channel`, `can_write_hub_channel` with positive role guards), enables RLS across all 16 Hub tables, hides soft-deleted/DLP revisions, isolates hidden-task Drive links, configures sanitized `realtime.send(...)` private broadcasts, private `hub-media` storage RLS, `hub_participant_directory()`, `bootstrap_project_hub_channels()`, and `soft_delete_hub_message()`.

### TypeScript Contracts, Validators & Tests
- `src/types/client-hub.ts`: Strict domain interfaces & union types (`AccountDomain` re-exported from `@/types/crm`, zero `any`).
- `src/types/crm.ts` & `src/app/lib/client-works-schemas.ts`: Optional Hub milestone fields (`is_client_visible`, `weight_percent`), strict ISO calendar validation, `isSafeHttpUrl` reuse, and duplicate milestone ID rejection.
- `src/app/lib/client-hub-schemas.ts`: `isSafeHttpUrl()`, `parseGoogleDriveUrl()` (with `/u/<n>/` & empty port checks), `verifyAudioMagicBytes()` (pure Web-API `TextDecoder`, ISO BMFF box/brand checks, polyglot block), hardened `scanHubTextForDlp()`, `computeDeterministicHubProgress()`, and all 18 Zod action input schemas.
- `tests/unit/hub-progress-and-schemas.test.ts` & `tests/rls/hub-core-isolation.test.ts`: Unit (`8/8`) & live PostgreSQL multi-role RLS/trigger test suites (`10/10` Hub + CRM isolation cases).
- `scripts/verify-hub-sprint-1.ts`: Automated 4-Block CTO Delivery Gate.

## Verification & Forensic Audit Status
- `npx tsx scripts/verify-hub-sprint-1.ts`: Passed (8/8 unit tests, 11/11 Hub + CRM RLS matrix tests, 0 `tsc` errors, 0 ESLint warnings).
- `npm run test:rls`: 34 passed, 0 failed, 1 pre-existing skipped (`tests/database/*.test.ts`).
- `npm run build`: Passed (51/51 static pages).
- Forensic CTO PR Audit: Rounds 1–3 CRITICAL/HIGH/MEDIUM findings remediated (`0 CRITICAL / 0 HIGH / 0 MEDIUM remaining`); see [sprint_1_forensic_audit_report.md](docs/client_hub/sprint_1_forensic_audit_report.md).
