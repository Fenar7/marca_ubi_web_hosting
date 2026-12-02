# Client Hub Sprint 0: Security Baseline, Edge Partition Firewall & Positive Role Guards

**Module:** Client Hub (`client-hub` Integration Track)  
**Sub-Branch:** `client-hub-sprint-0/security-partition-firewall` *(cut from `client-hub`; Git ref rules prohibit `client-hub/...` while `refs/heads/client-hub` exists)*  
**Target Base Branch:** `client-hub`  
**Authorship:** `Fenar7 <86710532+Fenar7@users.noreply.github.com>`  
**PRD Reference:** `docs/client_hub/marca_ubi_client_hub_master_prd.md` (`PRD-MARCA-CLIENT-HUB-2026-V1` — Sections 1, 6.1, 9 Sprint 0, 10, 11.1)  
**Edge Cases Addressed:** `EC #11` (Database/API Financial & PII Perimeter), `EC #12` (Portal Domain Partition Firewall)

---

## Executive Summary

Sprint 0 hardens the existing Marca Ubi Enterprise CRM perimeter **before** any Sprint 1 Client Hub tables, portals, or delivery roles are exposed in production. Introducing `employee`, `freelancer`, and `client` roles breaks negative authorization checks (`role !== 'viewer'`) and missing-claim defaults (`|| 'viewer'`). This PR establishes database-level domain isolation, fail-closed Next.js Edge Proxy partitioning, route-scoped browser security headers, and positive TypeScript allowlist guards across Server Actions, API routes, and CRM components.

---

## Key Engineering Deliverables

1. **Migration 1 (`supabase/migrations/20261202000001_client_hub_identity_and_crm_isolation.sql`):**
   - Extends `public.profiles` with roles `'employee'`, `'freelancer'`, and `'client'`, adds `account_domain` (`internal_crm` | `client_hub`), and adds `client_temp_password_expires_at` (`72h` temp password deadline).
   - Enforces immutable role-domain consistency (`chk_profiles_role_domain_consistency`, `chk_profiles_client_isolation`, `chk_profiles_delivery_isolation`) and deploys `public.validate_client_isolation()` trigger blocking non-object JSONB (`23514`), elevated permissions, or CRM `allowed_tabs` on non-commercial seats while scrubbing stale privileges cleanly during cross-role downgrades.
   - Adds pinned `STABLE SECURITY DEFINER` predicates `public.is_super_admin()`, `public.is_active_crm_staff()`, and `public.is_active_profile_self()` (avoiding self-referential RLS recursion on `profiles_select_scoped`), and restricts `current_user_role()` and `current_user_has_tab()` to `internal_crm` commercial staff with explicit `REVOKE FROM PUBLIC, anon`.
   - Hardens `profiles_select_scoped`, `profiles_update_policy` (locking `account_domain`, `client_temp_password_expires_at`, `email`, `job_title`, `invited_by`, and `created_at` against self-mutation), `public.crm_team_directory`, `agency_settings`, `lead_sources`, `funnel_statuses`, `client_works`, and `work_activities` against Client and Delivery-only access.
   - Replaces negative `'viewer'` checks in `batch_update_lead_status()` (`42501` for non-write roles) and tightens `inquiry_staff_role()`, `inquiry_can_access_leads()`, and `get_works_workspace_summary()` with `account_domain = 'internal_crm'` + positive commercial allowlists; extends `chk_team_audit_actions` for Client Hub lifecycle auditing.

2. **Positive Role Allowlists & Redirect Sanitization:**
   - Added `CRM_COMMERCIAL_ROLES`, `CRM_WRITE_ROLES`, `DELIVERY_STAFF_ROLES`, `hasInternalCrmReadAccess()`, `hasInternalCrmWriteAccess()`, `isCrmWriteRole()`, `isCrmReadRole()`, `isDeliveryStaffRole()`, and `isClientRole()` in `src/app/lib/team-permissions-config.ts`.
   - Added domain-prefix-enforced `sanitizeScopedRedirectUrl()` plus literal/single/double-encoded dot-segment traversal (`..`, `%2e%2e`, `%252e%252e`) and control-char (`%0d`/`%0a`/`%00`) rejection in `src/app/lib/auth-redirect.ts` (CWE-601 prevention).
   - Extended `src/types/crm.ts` (`AccountDomain`, `DeliveryStaffRole`, `HubClientRole`, optional `hub_enabled` / `client_progress_percent` / `account_domain`) and updated `CachedCallerProfile.role` in `src/app/lib/supabase/server.ts` to `AllProfileRole` while preserving `CRM_TAB_REGISTRY` (9 items) and `ROLE_DEFAULT_TABS` verbatim.

3. **Fail-Closed Edge Partition Firewall (`src/proxy.ts` & `src/app/admin/(workspace)/layout.tsx`):**
   - Expanded `proxy.ts` matcher to `['/admin', '/admin/:path*', '/hub', '/hub/:path*']`, rejects backslash/encoded delimiter/double-encoded traversal fail-closed (`HTTP 400`), collapses repeated slashes (`///` $\rightarrow$ `/`), and normalizes trailing slashes (`/admin/login/` $\rightarrow$ `/admin/login`).
   - Enforces non-client-writable `app_metadata` **exclusively** for role, domain, `status`, and `must_change_password` (no `user_metadata` trust): `client_hub` / `client` $\rightarrow$ `/hub` (or `/hub/reset-password`); `employee` / `freelancer` $\rightarrow$ `/admin/my-desk`; non-leadership barred from `/hub*` and `/admin/hub-inbox`.
   - Removed `'viewer'` fallback on missing `rawRole`, removed `ROLE_DEFAULT_TABS` fallback when `allowed_tabs` is explicitly `[]` (fail closed without redirect loops), and registered exact `/admin` (`command_center`).

4. **Route-Scoped Browser Security Headers (`next.config.ts`):**
   - Preserved strict global `/:path*` lockdown (`Permissions-Policy: camera=(), microphone=(), geolocation=()`, `X-Frame-Options: DENY`).
   - Appended route-scoped overrides after `/:path*` for both exact roots (`/hub`, `/admin/works`, `/admin/hub-inbox`, `/admin/my-desk`) and `/:path*` wildcards enabling `microphone=(self)`, `https://*.supabase.co` in `media-src`, and `frame-src 'self' https://drive.google.com https://docs.google.com`.

5. **Elimination of Negative `!== 'viewer'` Guards & Tandem Verification:**
   - Refactored Server Actions (`works.ts` preserving `validateNonViewerAssignees`, `leads.ts`, `leadInlineActions.ts` pre-lead `hasInternalCrmWriteAccess` check, `leadActivityActions.ts`, `schedulerActions.ts`, `stageTransitionActions.ts`, `batchLeads.ts`, `inquiries.ts`, `team.ts` `getPersonnelProfile`/`getPersonnelDeals`/`updatePersonnelCoordinates`, `avatarActions.ts`, `settings.ts`, `workloadActions.ts`), `/api/sales-funnel/kpis/route.ts`, `dashboardContracts.ts`, `navigationConfig.tsx`, `crmDirectory.ts`, `deals/dealPresentation.ts`, and all CRM SSR/Client workspaces (`page`, `analytics`, `deals`, `deals/[id]`, `ingestion`, `ingestion/[id]`, `leads`, `leads/[id]`, `settings`, `tasks`, `team`, `team/[id]`, `works`, `works/[id]`) to enforce `account_domain !== 'client_hub'` and positive CRM allowlists (`isCrmReadRole()` / `isCrmWriteRole()`).
   - Added runtime `HTTP 403`, path traversal (`HTTP 400` + post-resolution isolation), `user_metadata` spoof resistance, and Server Action denial coverage across `'viewer'`, `'employee'`, `'freelancer'`, and `'client'` roles in `tests/auth/partition_firewall.test.ts` alongside `scripts/verify-hub-sprint-0.ts` (including `self_update_preserves_locked_fields` recursion-free `42501` verification and unassigned-lead `IS DISTINCT FROM` `42501` verification).

---

## Verification Evidence

- `npm run test:boundaries`: Passed (`15` Server Action files, `68` valid async actions).
- `npx tsx scripts/verify-hub-sprint-0.ts`: Passed all 4 Blocks (live PostgreSQL Migration 1 deployment + 11/11 security functions + `42P17`-free self-update & `42501` column locks + `batch_update_lead_status` `42501` including unassigned lead for `sales_executive` + `client_works`/`work_activities`/`leads`/`lead_activities`/`team_audit_logs`/`inquiries` `0`-row isolation, static positive allowlist scan, `100/100` Block 3a unit & runtime firewall tests, `12/12` serialized Block 3b RLS tests).
- `npx tsx --test tests/unit/deals-board-presentation.test.ts tests/unit/phase-5-brand-upgrade-deals-and-dossier.test.ts tests/actions/*.test.ts tests/auth/*.test.ts`: Passed (`126` passed, `0` failed).
- `npm run test:rls`: Passed (`27` passed, `0` failed, `1` pre-existing skipped).
- `npx eslint --max-warnings=0` across all Sprint 0 modified/created files: `0` errors, `0` warnings.
- `npm run typecheck`: `0` errors.
- `npm run build`: Compiled cleanly (`51/51` pages + Edge Proxy).

See `docs/client_hub/sprint_0_forensic_audit_report.md` for the forensic audit log & remediation trace.
