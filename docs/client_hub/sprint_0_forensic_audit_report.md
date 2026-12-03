# Client Hub Sprint 0 — Forensic Adversarial Audit Report

**PR Under Review:** `#135` (`client-hub-sprint-0/security-partition-firewall` $\rightarrow$ `client-hub`)  
**PRD Baseline:** `docs/client_hub/marca_ubi_client_hub_master_prd.md` (`PRD-MARCA-CLIENT-HUB-2026-V1` — Sections 1, 6.1, 9 Sprint 0, 10, 11.1, EC #11 & EC #12)  
**Author Identity Enforced:** `Fenar7 <86710532+Fenar7@users.noreply.github.com>`

---

## Round 1 Forensic Audit Findings & Remediations

An adversarial forensic audit across PostgreSQL migrations/RPCs (`20261202000001` and prior 34 migrations), Edge Proxy (`src/proxy.ts`), browser headers (`next.config.ts`), redirect sanitizer (`src/app/lib/auth-redirect.ts`), Server Actions, API routes, SSR workspace pages, and test suites identified the following gaps:

| # | Severity | Surface / Symbol | Finding Summary | Remediation Applied |
|---|---|---|---|---|
| 1 | **CRITICAL** | `public.batch_update_lead_status` (`20261125120000`) & `src/app/actions/batchLeads.ts` | Legacy negative `IF v_actor_role = 'viewer'` check inside the `SECURITY DEFINER` batch RPC allowed `'client'`, `'employee'`, and `'freelancer'` accounts to bypass write guards; `batchLeads.ts` also relied solely on downstream DB checks without pre-RPC `isCrmWriteRole()` verification. | Replaced `batch_update_lead_status()` in Migration 1 (`20261202000001`) with `account_domain = 'internal_crm'` + positive write allowlist (`admin`, `sales_manager`, `sales_executive` raising `42501`); added `verifyBatchWriteCaller()` & domain check in `batchLeads.ts`; verified live `42501` denial across all 4 blocked roles. |
| 2 | **HIGH** | `public.client_works` & `public.work_activities` RLS (`20261201000001`, `20261201000002`) | Policies checked `p.status = 'active'` and lead columns (`creative_lead_id`, `tech_lead_id`, `account_lead_id`) without restricting to `p.account_domain = 'internal_crm'` and `CRM_COMMERCIAL_ROLES`. | Tightened `client_works_*` and `work_activities_*` RLS policies in Migration 1 to require `p.account_domain = 'internal_crm'` and positive commercial roles; verified live `0`-row isolation for `client`, `employee`, and `freelancer` even when referenced in lead columns. |
| 3 | **HIGH** | `public.validate_client_isolation()` (`20261202000001`) | Checked `v_has_elevated_feature` / `allowed_tabs` before checking `OLD.role <> NEW.role` transitions, causing legitimate admin/manager downgrades (`updateTeamUserRole`) to crash with `23514`. | Reordered transition logic in `validate_client_isolation()` to allow cross-role downgrades when not injecting new privileges and automatically scrub prior `allowed_tabs` and `feature_permissions`; verified live downgrade probe (`sales_manager -> employee -> client`). |
| 4 | **HIGH** | `tests/auth/partition_firewall.test.ts` Section 6 | Lacked live runtime assertions invoking `/api/sales-funnel/kpis` (`403`) and refactored Server Actions across `'viewer'`, `'employee'`, `'freelancer'`, and `'client'`. | Added Section 6 runtime tests inside Next.js AsyncLocalStorage request storage proving `HTTP 403` and pre-DB rejection across all blocked roles. |
| 5 | **MEDIUM** | `profiles_update_policy`, `current_user_role()`, `inquiry_staff_role()`, `inquiry_can_access_leads()`, `get_works_workspace_summary()`, & JSONB type safety | `profiles_update_policy` left identity columns unlocked; `jsonb_each_text('null'::jsonb)` crashed with `22023`; helper SQL functions omitted `account_domain = 'internal_crm'` and `REVOKE FROM PUBLIC, anon`. | Added `is_active_profile_self()`, `jsonb_typeof(...) = 'object'` guard (`23514`), restricted helper RPCs to `internal_crm` commercial roles with `REVOKE FROM PUBLIC, anon`, and verified live via `verify-hub-sprint-0.ts`. |
| 6 | **MEDIUM** | `src/proxy.ts`, `src/app/lib/auth-redirect.ts`, `next.config.ts`, & remaining CRM SSR pages | Trailing slashes (`/admin/login/`) missed route checks; `/admin/..%2fhub` bypassed single-form regex; exact route header roots omitted alongside `/:path*`; SSR pages lacked explicit positive `isCrmReadRole`/`isCrmWriteRole` checks. | Normalized trailing slashes in `proxy.ts`, extended `auth-redirect.ts` dot-segment regex, added exact root sources in `next.config.ts`, and guarded all remaining CRM SSR pages & helpers with positive role allowlists. |

---

## Round 2 Forensic Audit Findings & Remediations

Two independent forensic subagents (`SQL & RLS Re-Auditor` and `Edge Perimeter & TS Re-Auditor`) audited commit `8b64d0b`, finding **0 CRITICAL**, **2 HIGH**, **5 MEDIUM** (plus low defense-in-depth notes), AND live PostgreSQL verification surfaced **1 CRITICAL self-update RLS recursion bug (`42P17`)**. Every item has been remediated:

| # | Severity | Surface / Symbol | Finding Summary | Remediation Applied |
|---|---|---|---|---|
| R2-1 | **CRITICAL (Live PG Discovery)** | `profiles_update_policy` (`20261202000001`) | Self-referential `(SELECT p.<col> FROM public.profiles p WHERE p.id = auth.uid())` inside `WITH CHECK` triggered `SQLSTATE 42P17` infinite RLS recursion on authenticated self-updates. | Introduced `public.self_update_preserves_locked_fields(...)` (`STABLE SECURITY DEFINER`, `SET search_path = public, auth, pg_temp`, `IS NOT DISTINCT FROM` across 12 immutable columns including `last_login_at` and `client_temp_password_expires_at`, `anon` revoked). Verified live: self `full_name` update succeeds (`0` errors) and tampering raises `SQLSTATE 42501`. |
| R2-2 | **HIGH** | `src/proxy.ts` (`L126-163`) & `src/app/lib/auth-redirect.ts` | Encoded/double-encoded delimiters (`..%2f`, `%252e%252e`, `%5c`), repeated slashes (`///`), and encoded control chars (`%0d`/`%0a`/`%00`) needed explicit fail-closed blocking before prefix checks. | Rejected raw/encoded/double-encoded dot-segment traversal & backslashes (`HTTP 400`), collapsed slashes (`///` $\rightarrow$ `/`), extended `auth-redirect.ts` regex (`%0d`/`%0a`/`%00` + `%252e`), and added test coverage for both raw `400` blocks and post-URL-resolution `307` partition enforcement. |
| R2-3 | **HIGH** | `src/app/actions/team.ts` (`getPersonnelProfile`, `getPersonnelDeals`, `updatePersonnelCoordinates`) & `avatarActions.ts` | `isSelf` bypassed `isCrmReadRole()` / `account_domain`, allowing `client`/`employee`/`freelancer` accounts to execute CRM dossier queries on themselves. | Enforced `hasInternalCrmReadAccess(callerProfile)` (`status === 'active'`, `account_domain !== 'client_hub'`, `isCrmReadRole(role)`) prior to `isSelf`/`hasDirectoryPrivilege` across `team.ts` and `avatarActions.ts`. |
| R2-4 | **MEDIUM** | `public.batch_update_lead_status` (`20261202000001`) & dead `get_works_workspace_summary` overload | `v_lead.assigned_to != p_actor_id` evaluated `NULL != p_actor_id` to `NULL` on unassigned leads; superseded 6-arg overload of `get_works_workspace_summary` still existed in schema. | Changed to `v_lead.assigned_to IS DISTINCT FROM p_actor_id` (`42501` verified live on unassigned lead as `sales_executive`) and dropped the superseded 6-arg overload of `get_works_workspace_summary`. |
| R2-5 | **MEDIUM** | `src/proxy.ts` (`L196-218`) | Trusted `user.user_metadata` as fallback for `status` and `must_change_password`, exposing client-writable self-DoS. | Removed all `user_metadata` fallbacks; `proxy.ts` now reads role, domain, `status`, and `must_change_password` strictly from `app_metadata`. |
| R2-6 | **MEDIUM** | `src/app/actions/leadInlineActions.ts` | Queried `public.leads` and checked conversion lock prior to `isCrmWriteRole()`, leaking deal existence/conversion to non-write callers. | Moved `hasInternalCrmWriteAccess(profile)` check before querying `public.leads`; removed `/rest/v1/leads` mock in `partition_firewall.test.ts` to prove early `403` exit. |
| R2-7 | **MEDIUM** | `src/app/actions/settings.ts`, `leads.ts`, `workloadActions.ts`, `server.ts`, & all CRM SSR pages | Missing `hasInternalCrmReadAccess()` / `account_domain === 'client_hub'` checks in read actions & SSR workspace pages; `CachedCallerProfile.role` typed narrowly as `CrmUserRole`. | Added `hasInternalCrmReadAccess` to `getAgencySettingsAction`, `getActiveLeadSourcesAction`, `getActiveTeamAssignees`; enforced `account_domain === 'client_hub'` redirect across all CRM SSR pages; typed `CachedCallerProfile.role` as `AllProfileRole`; verified via `tsc --noEmit` + runtime tests. |

---

## Verification Evidence (Post-Remediation Round 2)

- **4-Block CTO Delivery Gate (`npx tsx scripts/verify-hub-sprint-0.ts`):** PASS (`exit 0`)
  - Block 1 (`npm run test:boundaries`): 15 Server Action modules, 68 async actions verified.
  - Block 2: Zero negative `'viewer'` guards & zero explicit `any` types across Sprint 0 scope.
  - Block 3 Postgres Matrix: Live Migration `20261202000001` applied cleanly; 11/11 functions with pinned `search_path` and `anon`/`PUBLIC` revoked; recursion-free `full_name` self-update + `42501` column locks; `batch_update_lead_status` `42501` (including unassigned lead as `sales_executive`); `0`-row isolation on `crm_team_directory`/`lead_sources`/`funnel_statuses`/`agency_settings`/`client_works`/`work_activities`/`leads`/`lead_activities`/`team_audit_logs`/`inquiries`; `get_works_workspace_summary` `42501` denial; `23514` on non-object JSONB; clean cross-role downgrade scrubbing.
  - Block 3a Unit & Firewall Matrix: `100` passed, `0` failed.
  - Block 3b Serialized RLS Matrix: `12` passed, `0` failed.
  - Block 4a (`npm run typecheck`): `0` errors.
  - Block 4b (`eslint --max-warnings=0`): `0` errors, `0` warnings across all touched modules.
- **Full RLS Regression Suite (`npm run test:rls`):** `27` passed, `0` failed, `1` pre-existing skipped.
- **Extended Unit, Deals, Actions & Auth Suite:** `126` passed, `0` failed.
- **Production Build (`npm run build`):** `51/51` routes compiled cleanly alongside `ƒ Proxy (Middleware)`.

---

## Round 3 Forensic Re-Audit & Final Closeout

Two independent Round 3 forensic verification subagents reviewed commit `67a14c2` against `PRD-MARCA-CLIENT-HUB-2026-V1`:

1. **Forensic SQL & RLS Verifier Verdict:** **PASS — 0 CRITICAL, 0 HIGH, 0 MEDIUM remaining** across Migration `20261202000001`, prior 34 migrations, all 17 `public.profiles` columns (`self_update_preserves_locked_fields` + 4 mutable/trigger-managed fields), 11/11 security functions, unassigned-lead `IS DISTINCT FROM` guard in `batch_update_lead_status`, superseded 6-arg `get_works_workspace_summary` overload removal, and `verify-hub-sprint-0.ts` assertions.
2. **Forensic Perimeter & TS Verifier Verdict:** Verified `0 CRITICAL` and `0 HIGH` remaining across `src/proxy.ts`, `next.config.ts`, `team-permissions-config.ts`, `server.ts`, Server Actions, API routes, and `partition_firewall.test.ts`; identified 2 remaining **MEDIUM** edge hardening gaps, both immediately remediated and re-verified:
   - **`src/app/lib/auth-redirect.ts` (`L50`):** Updated dot-segment traversal regex to `(?:\.|%2e|%252e){2}` so double-encoded `/admin/%252e%252e/hub` and `/hub/%252e%252e/admin` are rejected directly by `sanitizeRedirectUrl()` / `sanitizeScopedRedirectUrl()`; added assertions in `tests/auth/partition_firewall.test.ts`.
   - **Dynamic SSR Dossier Routes (`deals/[id]/page.tsx`, `leads/[id]/page.tsx`, `team/[id]/page.tsx`):** Added explicit `profile.account_domain === 'client_hub'` $\rightarrow$ `redirect('/hub')` guards (plus `generateMetadata` & `isCrmReadRole()` guards on `team/[id]/page.tsx` using `getCachedCallerProfile()`).

*All 4 CTO Gate Blocks, live PostgreSQL checks, ESLint `--max-warnings=0`, `npm run typecheck`, `npm run test:rls`, extended test suites (`126/126`), and `npm run build` (`51/51` routes) re-passed after the final edit.*
