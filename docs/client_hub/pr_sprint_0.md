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
   - Enforces immutable role-domain consistency (`chk_profiles_role_domain_consistency`, `chk_profiles_client_isolation`, `chk_profiles_delivery_isolation`) and deploys `public.validate_client_isolation()` trigger blocking elevated permissions or CRM `allowed_tabs` on non-commercial seats (`SQLSTATE 23514`).
   - Adds pinned `STABLE SECURITY DEFINER` predicates `public.is_super_admin()` and `public.is_active_crm_staff()`.
   - Hardens `profiles_update_policy` (including immutability of `account_domain` and `client_temp_password_expires_at`), `public.crm_team_directory`, `agency_settings`, `lead_sources`, and `funnel_statuses`, and extends `chk_team_audit_actions` for Client Hub lifecycle auditing.

2. **Positive Role Allowlists & Redirect Sanitization:**
   - Added `CRM_COMMERCIAL_ROLES`, `CRM_WRITE_ROLES`, `DELIVERY_STAFF_ROLES`, `isCrmWriteRole()`, `isCrmReadRole()`, `isDeliveryStaffRole()`, and `isClientRole()` in `src/app/lib/team-permissions-config.ts`.
   - Added domain-prefix-enforced `sanitizeScopedRedirectUrl()` in `src/app/lib/auth-redirect.ts` (CWE-601 cross-portal redirect prevention).
   - Extended `src/types/crm.ts` (`AccountDomain`, `DeliveryStaffRole`, `HubClientRole`, optional `hub_enabled` / `client_progress_percent` / `account_domain`) and `src/app/lib/supabase/server.ts` while preserving `CRM_TAB_REGISTRY` (9 items) and `ROLE_DEFAULT_TABS` verbatim.

3. **Fail-Closed Edge Partition Firewall (`src/proxy.ts` & `src/app/admin/(workspace)/layout.tsx`):**
   - Expanded `proxy.ts` matcher to `['/admin', '/admin/:path*', '/hub', '/hub/:path*']`.
   - Enforces `app_metadata` domain & role partitions: `client_hub` / `client` $\rightarrow$ `/hub` (or `/hub/reset-password`); `employee` / `freelancer` $\rightarrow$ `/admin/my-desk`; non-leadership barred from `/hub*` and `/admin/hub-inbox`.
   - Removed `'viewer'` fallback on missing `rawRole`, removed `ROLE_DEFAULT_TABS` fallback when `allowed_tabs` is explicitly `[]` (fail closed without redirect loops), and registered exact `/admin` (`command_center`).

4. **Route-Scoped Browser Security Headers (`next.config.ts`):**
   - Preserved strict global `/:path*` lockdown (`Permissions-Policy: camera=(), microphone=(), geolocation=()`, `X-Frame-Options: DENY`).
   - Appended route-scoped overrides after `/:path*` for `/hub/:path*`, `/admin/works/:path*`, `/admin/hub-inbox/:path*`, and `/admin/my-desk/:path*` enabling `microphone=(self)`, `https://*.supabase.co` in `media-src`, and `frame-src 'self' https://drive.google.com https://docs.google.com`.

5. **Elimination of Negative `!== 'viewer'` Guards & Tandem Verification:**
   - Refactored Server Actions (`works.ts` preserving `validateNonViewerAssignees`, `leads.ts`, `leadInlineActions.ts`, `leadActivityActions.ts`, `schedulerActions.ts`, `stageTransitionActions.ts`, `batchLeads.ts`, `inquiries.ts`), `/api/sales-funnel/kpis/route.ts`, `dashboardContracts.ts`, `navigationConfig.tsx`, `crmDirectory.ts`, and CRM SSR/Client workspaces to use `isCrmReadRole()` / `isCrmWriteRole()`.
   - Added `tests/auth/partition_firewall.test.ts` and `scripts/verify-hub-sprint-0.ts` (4-Block CTO Gate), and aligned `tests/unit/phase-4-redesign-funnel-workspaces.test.ts` in tandem.

---

## Verification Evidence

- `npm run test:boundaries`: Passed (`15` Server Action files, `68` valid async actions).
- `npx tsx scripts/verify-hub-sprint-0.ts`: Passed all 4 Blocks (live PostgreSQL Migration 1 deployment + multi-role isolation matrix, static positive allowlist scan, `95/95` Sprint 0 & phase regression unit tests, `12/12` serialized RLS tests).
- `npm run test:rls`: Passed (`27` passed, `0` failed, `1` pre-existing skipped).
- `npx eslint --max-warnings=0` across all Sprint 0 modified/created files: `0` errors, `0` warnings.
- `npm run typecheck`: `0` errors.
- `npm run build`: Compiled cleanly (`51/51` pages + Edge Proxy).
