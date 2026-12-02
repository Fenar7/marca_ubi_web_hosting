# Client Hub Sprint 1: Core Relational Schema, Safe Projections & RLS Engine

## Summary
Implements the full PostgreSQL relational foundation, sanitized projections, Row Level Security (RLS) policy engine, tamper-proof triggers, deterministic progress calculation, private Realtime broadcasts, 800 MiB storage quota locking, and pure-TypeScript contracts/validators for the Marca Ubi Client Hub.

## Deliverables
### PostgreSQL Migrations (`supabase/migrations/`)
- `20261202000002_client_hub_projects_safe_members_tasks.sql`: Extends `client_works` with Hub activation metadata and `dlp_client_mode`, creates `hub_projects_safe` (stripping commercial/CRM fields) with sync triggers + backfill, `work_members`, `work_tasks` (role-based field locks & re-approval timestamp refresh), `hub_task_internal_notes`, and `compute_client_work_progress()`.
- `20261202000003_client_hub_channels_messages_threads.sql`: Creates `are_valid_waveform_peaks()`, `hub_channels`, `hub_channel_members` (with self-update lock preventing `'deny'` bypass), `hub_messages` (15-minute edit lock, `dlp_flagged` tamper lock, `FOR SHARE` TOCTOU thread lock, `REVOKE DELETE`), `hub_message_revisions`, `hub_message_reactions`, `hub_voice_notes` (`audio/ogg` support), `hub_drive_links`, and `get_hub_channel_feed()`.
- `20261202000004_client_hub_dlp_escalations_quota_audit.sql`: Creates `hub_audit_logs`, `hub_dlp_whitelist`, `hub_dlp_incidents` (with forensic evidence immutability trigger), `escalation_code_seq` + `hub_escalations` (confidential `manager_complaint` isolation), `hub_storage_usage` + `reserve_hub_media_slot()` advisory lock (800 MiB / 2.5 MiB enforcement), `sweep_stale_hub_media_reservations()`, and `hub_keepalive_ping()`.
- `20261202000005_client_hub_rls_realtime_storage_rpcs.sql`: Defines non-recursive security-definer access helpers (`can_access_hub_project`, `is_active_work_manager`, `is_active_work_staff`, `can_read_hub_channel`, `can_write_hub_channel` with positive role guards blocking CRM downgrades to `viewer`), enables RLS across all 16 Hub tables, configures sanitized `realtime.send(...)` private broadcasts, private `hub-media` storage RLS, `hub_participant_directory()`, and `bootstrap_project_hub_channels()`.

### TypeScript Contracts, Validators & Tests
- `src/types/client-hub.ts`: Strict domain interfaces & union types (`AccountDomain` re-exported from `@/types/crm`, zero `any`).
- `src/types/crm.ts` & `src/app/lib/client-works-schemas.ts`: Optional Hub milestone fields (`is_client_visible`, `weight_percent`) and `client_works` Hub metadata compatibility.
- `src/app/lib/client-hub-schemas.ts`: `isSafeHttpUrl()`, `parseGoogleDriveUrl()`, `verifyAudioMagicBytes()`, `scanHubTextForDlp()`, `computeDeterministicHubProgress()`, and all 18 Zod action input schemas.
- `tests/unit/hub-progress-and-schemas.test.ts` & `tests/rls/hub-core-isolation.test.ts`: Unit & live PostgreSQL multi-role RLS/trigger test suites.
- `scripts/verify-hub-sprint-1.ts`: Automated 4-Block CTO Delivery Gate.

## Verification Status
- `npx tsx scripts/verify-hub-sprint-1.ts`: Passed (Block 1 Server Action Boundaries, Block 2 Zero `any`/separators, Block 3 DB migrations + 8/8 unit tests + 9/9 Hub & CRM RLS tests, Block 4 `tsc --noEmit` + `eslint --max-warnings=0`).
- `npm run test:rls`: 32 passed, 0 failed, 1 pre-existing skipped (`tests/database/*.test.ts`).
- `npm run build`: Passed (51/51 static pages).
- Forensic CTO PR Audit: Pending multi-agent audit loop on open PR.
