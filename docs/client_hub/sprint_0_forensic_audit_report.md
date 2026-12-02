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
| 4 | **HIGH** | `tests/auth/partition_firewall.test.ts` Section 6 | Lacked live runtime assertions invoking `/api/sales-funnel/kpis` (`403`) and refactored Server Actions across `'viewer'`, `'employee'`, `'freelancer'`, and `'client'`. | Added Section 6 runtime tests inside Next.js AsyncLocalStorage request storage (`19/19` tests pass) proving `HTTP 403` and pre-DB rejection across all blocked roles. |
| 5 | **MEDIUM** | `profiles_update_policy`, `current_user_role()`, `inquiry_staff_role()`, `inquiry_can_access_leads()`, `get_works_workspace_summary()`, & JSONB type safety | `profiles_update_policy` left `email`/`job_title`/`invited_by`/`created_at` unlocked; `jsonb_each_text('null'::jsonb)` crashed with `22023`; helper SQL functions omitted `account_domain = 'internal_crm'` and `REVOKE FROM PUBLIC, anon`. | Added `is_active_profile_self()`, locked immutable identity columns, added `jsonb_typeof(...) = 'object'` guard (`23514`), restricted helper RPCs to `internal_crm` commercial roles with `REVOKE FROM PUBLIC, anon`, and verified live via `verify-hub-sprint-0.ts`. |
| 6 | **MEDIUM** | `src/proxy.ts`, `src/app/lib/auth-redirect.ts`, `next.config.ts`, & remaining CRM SSR pages | Trailing slashes (`/admin/login/`) missed route checks; `/admin/..%2fhub` bypassed single-form regex; exact route header roots (`/hub`, `/admin/works`, `/admin/hub-inbox`, `/admin/my-desk`) omitted alongside `/:path*`; SSR pages (`analytics`, `ingestion`, `ingestion/[id]`, `settings`, `works`, `works/[id]`, `team`, `deals/dealPresentation.ts`) lacked explicit positive `isCrmReadRole`/`isCrmWriteRole` checks. | Normalized trailing slashes in `proxy.ts`, extended `auth-redirect.ts` dot-segment regex to block `%2f`/`%5c` traversal variants, added exact root sources in `next.config.ts`, and guarded all remaining CRM SSR pages & helpers with positive role allowlists. |

---

## Verification Evidence (Post-Remediation Round 1)

- **4-Block CTO Delivery Gate (`npx tsx scripts/verify-hub-sprint-0.ts`):** PASS (`exit 0`)
  - Block 1 (`npm run test:boundaries`): 15 Server Action modules, 68 async actions verified.
  - Block 2: Zero negative `'viewer'` guards & zero explicit `any` types across Sprint 0 scope.
  - Block 3 Postgres Matrix: Live Migration `20261202000001` applied cleanly; verified `42501` on `batch_update_lead_status`, `0`-row isolation on `crm_team_directory`/`lead_sources`/`funnel_statuses`/`agency_settings`/`client_works`/`work_activities`, `23514` on non-object JSONB, and clean cross-role downgrade scrubbing.
  - Block 3a Unit & Firewall Matrix: `98` passed, `0` failed.
  - Block 3b Serialized RLS Matrix: `12` passed, `0` failed.
  - Block 4a (`npm run typecheck`): `0` errors.
  - Block 4b (`eslint --max-warnings=0`): `0` errors, `0` warnings.
- **Extended Unit, Deals, Actions & Auth Suite:** `124` passed, `0` failed.
- **Full RLS Regression Suite (`npm run test:rls`):** `27` passed, `0` failed, `1` pre-existing skipped.
- **Production Build (`npm run build`):** `51/51` routes compiled cleanly alongside `ƒ Proxy (Middleware)`.

---

## Round 2 Forensic Re-Audit Status

*Pending independent adversarial re-audit on pushed remediation commit (`client-hub-sprint-0/security-partition-firewall`).*
