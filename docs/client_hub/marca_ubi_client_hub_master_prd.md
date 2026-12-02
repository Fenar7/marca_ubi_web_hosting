# Marca Ubi Client Hub — Master Product Requirements & Production Engineering PRD

> **Document ID:** `PRD-MARCA-CLIENT-HUB-2026-V1`  
> **Status:** `Engineering Execution Ready (Non-Implementation Handoff Specification)`  
> **Concept Blueprint Source:** [`marca_ubi_client_hub_concept_document.md`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/docs/client_hub/marca_ubi_client_hub_concept_document.md) (`CONCEPT-MARCA-CLIENT-HUB-2026-V2`)  
> **Codebase Baseline Audited:** Branch `redesign/inquiries-works-production-rebuild` (latest SQL migration `20261201000003_record_inquiry_lead_creation_repair.sql`; Next.js `16.1.6`, React `19.2.3`, Supabase SSR `0.12.7`, Playwright `1.64.1`, `tsx --test`)  
> **Target Module Integration Branch:** `client-hub` (branched from `redesign/inquiries-works-production-rebuild`)  
> **Design Direction:** Marca Ubi Editorial Luxury (`dial ENERGY 2 · RHYTHM 2 · MOTION 1`) — `#ffffff` / `#f5f5f3` / `#111111` / `#ea002a` (`CircularXX`, `Graphik`, `Helvetica Neue`)  
> **Infrastructure Envelope:** Supabase Free Tier (`500 MB` DB, `0.5 GB` RAM Nano, `1 GB` Storage [`800 MB` soft lock / `650 MB` alert], `200` concurrent Realtime sockets, `2M` Broadcast messages/month) + Custom SMTP + Google Drive Embedded Previews

---

## Executive Engineering Summary

This Master PRD translates the approved **Marca Ubi Client Hub Concept V2** directly into an actionable, production-grade engineering blueprint. An internal engineering team (Frontend, Backend, PostgreSQL/RLS, Security, and QA) can execute Sprints 0 through 7 sequentially from this single document without ambiguity, architectural drift, AI slop, or missed security edge cases.

### Core Product Capabilities Delivered Across Sprints 0–7
1. **Opt-In Per-Project Client Portal (`/hub/[projectCode]`):** External clients only gain Hub credentials and portal access when Super Admin toggles **`Client Hub: ON`** for a specific converted `client_works` engagement. Projects with Client Hub disabled remain 100% hidden (`0` rows via RLS).
2. **Strict Four-Tier Hierarchy & Domain Firewall:** Cleanly partitions external `client_hub` seats (`client_primary`, `client_stakeholder`) from internal `internal_crm` leadership (`admin`, `sales_manager` / `manager`) and delivery contributors (`employee`, `freelancer`), blocking every cross-domain route, Server Action, API endpoint, and commercial column (`contract_value`, `lead_id`, `notes`, staff personal emails/phones).
3. **Slack/Discord Hybrid Real-Time Workspace:** Categorized project channels (`#general`, `#design`, `#development`), agency-only `#internal-ops` (`team_internal`), **Super-Admin + Client Exclusive `#financials`** (`super_admin_client_only`, completely invisible and SQLSTATE `42501`-locked against Managers and Contractors), and **`direct_monitored` 1:1 threads** with mandatory PM audit oversight.
4. **Cross-Browser WhatsApp-Style Voice Notes & Google Drive Embedded Modal:** Browser-compatible capture (`audio/mp4` iOS-first $\rightarrow$ `audio/webm;codecs=opus` with `fix-webm-duration` duration repair), capture-time `AnalyserNode` 64-bar waveform peaks (zero `decodeAudioData()`), 1-second IndexedDB crash recovery, advisory-locked `800 MB` Storage soft cap, HTTP `206` Range playback, canonical Google Drive URL parser (`?resourcekey=` preserved), and focus-trapped `/preview` iframe modal with `403`/Safari recovery CTAs.
5. **3-Layer Anti-Bypass DLP Engine & Confidential Escalations (`ESC-1001+`):** Normalizes obfuscated phone numbers, emails, WhatsApp/Telegram links, and Calendly URLs (`\u200B`, fullwidth Unicode, spaced/spelled digits, `[at] dot`), plus an immutable Escalation SLA Desk where `manager_complaint` and `billing_dispute` tickets are unconditionally pinned to `super_admin_only`.
6. **Zero-Regression Security & Continuity Operations:** Eliminates every existing negative `role !== 'viewer'` guard before introducing new roles, adds a 48-hour Supabase Free Tier keepalive cron preventing 7-day auto-pause, and includes weekly encrypted `pg_dump` backups.

---

## Table of Contents

- [1. Current State Codebase Baseline & Integration Handoff Map](#1-current-state-codebase-baseline--integration-handoff-map)
- [2. Master Git Branching Strategy & Sprint Release Governance](#2-master-git-branching-strategy--sprint-release-governance)
- [3. Four-Tier Actor Model, Portal Partitioning & Daily Workflows](#3-four-tier-actor-model-portal-partitioning--daily-workflows)
- [4. Complete Feature Specifications & Business Invariants](#4-complete-feature-specifications--business-invariants)
- [5. Editorial Luxury UI/UX Blueprints, Wireframes & Route Specs](#5-editorial-luxury-uiux-blueprints-wireframes--route-specs)
- [6. Complete PostgreSQL & Supabase Security DDL Specifications (Migrations 1–5)](#6-complete-postgresql--supabase-security-ddl-specifications-migrations-15)
- [7. TypeScript Domain Contracts, Zod Validation & Server Action / API Contracts](#7-typescript-domain-contracts-zod-validation--server-action--api-contracts)
- [8. Exhaustive Edge-Case & Failure Mode Matrix (Cases #1 – #32)](#8-exhaustive-edge-case--failure-mode-matrix-cases-1--32)
- [9. Granular 8-Sprint Engineering Execution Roadmap (Sprint 0 – Sprint 7)](#9-granular-8-sprint-engineering-execution-roadmap-sprint-0--sprint-7)
- [10. Engineering Standards, Zero-Slop Guardrails & CTO Code-Review Checklist](#10-engineering-standards-zero-slop-guardrails--cto-code-review-checklist)
- [11. Full Verification, RLS Security, Multi-Browser E2E & Ops Runbook](#11-full-verification-rls-security-multi-browser-e2e--ops-runbook)

---

## 1. Current State Codebase Baseline & Integration Handoff Map

Before writing Sprint 1 tables or UI components, engineers **must** understand the exact baseline verified on `redesign/inquiries-works-production-rebuild`. Several existing security and test invariants require structured upgrades in **Sprint 0** so adding `employee`, `freelancer`, and `client` roles never triggers privilege escalation or regresses existing CRM tests.

### 1.1 Existing Codebase Entrypoints & Required Upgrades

| File / Module | Current Verified Baseline Behavior | Exact Upgrade Required (Sprint Scope) |
|---|---|---|
| [`src/proxy.ts`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/src/proxy.ts) | Exports `proxy`, `middleware`, `default`, `createRedirectResponse`, `config = { matcher: ['/admin', '/admin/:path*'] }`. Defaults missing `rawRole` to `'viewer'`; `ROUTE_TAB_MAP` omits `/admin` (`command_center`), `/admin/my-desk`, and `/admin/hub-inbox`; empty `allowed_tabs = []` falls back to `ROLE_DEFAULT_TABS`. | **Sprint 0:** Expand `config.matcher` to `['/admin', '/admin/:path*', '/hub', '/hub/:path*']`. Enforce `app_metadata.account_domain` partition firewall (`client_hub` / `client` $\rightarrow$ `307 /hub`; `employee`/`freelancer` $\rightarrow$ `/admin/my-desk`). Remove `'viewer'` fallback & empty `allowed_tabs` default grant (fail closed). Add `/admin` (`command_center`), `/admin/my-desk`, `/admin/hub-inbox`. Preserve `createRedirectResponse` cookie sync for `tests/auth/middleware_and_login.test.ts`. |
| [`next.config.ts`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/next.config.ts) | Applies global `securityHeaders` to `/:path*`: `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`, CSP `media-src 'self' blob: data: https://*.amazonaws.com`, and omits `frame-src` (defaulting to `'self'`). | **Sprint 0:** Keep strict `/:path*` rule intact (required by `tests/auth/middleware_and_login.test.ts`). Append route-scoped overrides **after** `/:path*` for `/hub/:path*`, `/admin/works/:path*`, `/admin/hub-inbox/:path*`, and `/admin/my-desk/:path*` granting `Permissions-Policy: camera=(), microphone=(self), geolocation=()`, adding `https://*.supabase.co` to `media-src`, and adding `frame-src 'self' https://drive.google.com https://docs.google.com;`. |
| [`src/types/crm.ts`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/src/types/crm.ts) | Defines `CrmUserRole`, `CRM_TAB_REGISTRY` (9 items), `ROLE_DEFAULT_TABS`, `ROLE_DEFAULT_FEATURES`, `ClientWorkItem`, `WorkActivityEventType`, `CurrentUserSession`. | **Sprint 0–1:** Preserve `CRM_TAB_REGISTRY.length === 9`, `PERMISSION_ENCLAVES.length === 3`, and `ROLE_DEFAULT_TABS` verbatim so `tests/unit/phase-1..3` stay green. Add optional `account_domain?: AccountDomain`, `hub_enabled?: boolean`, `client_progress_percent?: number`, and place all Hub interfaces in `src/types/client-hub.ts`. |
| [`src/app/actions/auth.ts`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/src/app/actions/auth.ts) | Handles `loginAction`, `signupAction`, `resetTemporaryPassword`, `logoutAction`. Syncs `app_metadata`; routes `must_change_password` to `/admin/reset-password`. | **Sprint 2:** Add `hubLoginAction` + upgrade `loginAction` / `resetTemporaryPassword` / `logoutAction` to sync `account_domain`, block `client_hub` users from CRM login, route `client_hub` `must_change_password` to `/hub/reset-password`, enforce `72h` unactivated temp password expiry, and route `employee`/`freelancer` to `/admin/my-desk`. |
| [`src/app/actions/team.ts`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/src/app/actions/team.ts) | Implements `assertActiveAdmin()`, two-phase Auth + `profiles` provisioning with compensating `deleteUser`, `suspendTeamUser`, `updateTeamUserRole`. | **Sprint 2–3:** Preserve Sales Funnel provisioning untouched; add Delivery Personnel (`employee` / `freelancer`) provisioning (`allowed_tabs: []`, `feature_permissions: all-false`); update `updateTeamUserRole` to revoke global tokens via `adminClient.auth.admin.signOut(uid, 'global')` on any role downgrade while respecting `trg_protect_sole_admin`. |
| [`src/app/actions/works.ts`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/src/app/actions/works.ts) | Uses `role === 'viewer'` / `validateNonViewerAssignees` guards (`L180`, `L215`, `L236`) and `ASSIGNABLE_STAFF_ROLES`. | **Sprint 0:** Refactor negative viewer checks into positive allowlist checks (`!isCrmWriteRole(role)`) inside `authenticateAndAuthorizeCaller` and `validateNonViewerAssignees` (keep symbol name for `tests/unit/inquiries-works-production-rebuild.test.ts:146`). |
| [`WorkDetailWorkspaceClient.tsx`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/src/app/admin/(workspace)/works/%5Bid%5D/WorkDetailWorkspaceClient.tsx) | 7/5 Engagement Command Workspace with inline milestones, details form, leads (`account/creative/tech`), local `isSafeHttpUrl`, `work_activities`. | **Sprint 3 & 6:** Import shared `isSafeHttpUrl` from `client-hub-schemas.ts`. Add Hub status pill, `Manage Client Hub` button (`480px` Drawer), `Open Hub Mirror` toggle, `SquadRosterPanel` (`work_members`), collapsible relational `WorkTasksAccordion`, and sub-tabs for Hub Moderation & Escalations. |
| [`AdminWorkspaceShell.tsx`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/src/app/admin/components/layout/AdminWorkspaceShell.tsx) & `navigationConfig.tsx` | Renders 2-group, 9-item `NAVIGATION_GROUPS` and checks `currentUser.role !== 'viewer'`. | **Sprint 0 & 6:** Keep `NAVIGATION_GROUPS` at 9 items (`tests/unit/phase-2-navigation-and-routes.test.ts`). Add `HUB_OPERATIONS_NAV` (`/admin/hub-inbox`) & `DELIVERY_DESK_NAV` (`/admin/my-desk`) helpers. Replace `!== 'viewer'` checks with `isCrmWriteRole(currentUser.role)`. |
| [`UnifiedModal.module.scss`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/src/app/admin/components/modals/UnifiedModal.module.scss) | Canonical Editorial Luxury modal styles (`#ffffff` dialog, `16px` radius, `44px` controls, `#ea002a` CTA, `#9c001e` focus ring). | **Sprint 3–6:** Import and compose directly for Google Drive Preview Modal, Client Seat Modal, Escalation Ticket Modal, and Channel Reclassification Modal. |
| [`src/app/api/auth/callback/route.ts`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/src/app/api/auth/callback/route.ts) | Exchanges PKCE `?code=` and redirects via `sanitizeRedirectUrl(rawNext, '/admin')`. | **Sprint 2:** Read verified `app_metadata.account_domain` & `must_change_password`: lock `client_hub` callbacks strictly to `/hub*` (`/hub/reset-password` or `/hub`) and error redirects to `/hub/login` when originating from Hub. |
| Existing RLS Policies (`supabase/migrations/*`) | `lead_sources`, `funnel_statuses`, and `agency_settings` allow general active authenticated selects; `client_works_select_policy` asserted by `tests/rls/client-works-isolation.test.ts`. | **Sprint 0–1:** Tighten `lead_sources`, `funnel_statuses`, `agency_settings`, `crm_team_directory`, and `client_works` to `public.is_active_crm_staff()` (`account_domain = 'internal_crm' AND role IN ('admin','sales_manager','sales_executive','viewer')`), preserving `'creative_lead_id'`, `'tech_lead_id'`, `'assigned_to'` substrings in `client_works_select_policy`. |

### 1.2 Mandatory Positive-Allowlist Refactoring & Test Preservation Rules
Introducing `'employee'`, `'freelancer'`, and `'client'` breaks any authorization gate written negatively as `role !== 'viewer'`. In **Sprint 0**, engineers MUST introduce canonical helpers in [`src/app/lib/team-permissions-config.ts`](file:///F:/Fenar/Marca%20Ubi/Web_Works/marca_ubi_web_hosting/src/app/lib/team-permissions-config.ts) (and re-export via `crm-role-guards.ts` if split):

```ts
export const CRM_COMMERCIAL_ROLES = ['admin', 'sales_manager', 'sales_executive', 'viewer'] as const;
export const CRM_WRITE_ROLES = ['admin', 'sales_manager', 'sales_executive'] as const;
export const DELIVERY_STAFF_ROLES = ['employee', 'freelancer'] as const;
export type CrmWriteRole = (typeof CRM_WRITE_ROLES)[number];

export function isCrmWriteRole(role: string | null | undefined): role is CrmWriteRole {
  return typeof role === 'string' && (CRM_WRITE_ROLES as readonly string[]).includes(role);
}

export function isCrmReadRole(role: string | null | undefined): boolean {
  return typeof role === 'string' && (CRM_COMMERCIAL_ROLES as readonly string[]).includes(role);
}
```

- **Tandem Test Alignment Rule:** Refactor all negative viewer checks across `works.ts`, `leads.ts`, `leadInlineActions.ts`, `leadActivityActions.ts`, `schedulerActions.ts`, `stageTransitionActions.ts`, `batchLeads.ts`, `/api/sales-funnel/kpis/route.ts`, `(workspace)/layout.tsx`, `page.tsx`, `deals/page.tsx`, `tasks/page.tsx`, `WorksWorkspaceClient.tsx`, `LeadsWorkspaceClient.tsx`, `LeadDossierWorkspaceClient.tsx`, `LeadMobileCard.tsx`, `LeadsDataGrid.tsx`, and `WorkspaceLauncher.tsx` to `isCrmWriteRole(...)`. Update `tests/unit/phase-4-redesign-funnel-workspaces.test.ts` (lines `115`, `121`) in the same Sprint 0 commit so static substring assertions verify `isCrmWriteRole(userRole)`. Preserve `"validateNonViewerAssignees"` inside `src/app/actions/works.ts` to satisfy `tests/unit/inquiries-works-production-rebuild.test.ts:146`.

---

## 2. Master Git Branching Strategy & Sprint Release Governance

### 2.1 Non-Negotiable Repository & Pull Request Laws
1. **Strict 3-Tier Branch Hierarchy:**
   - **Repository Base:** `redesign/inquiries-works-production-rebuild`
   - **Main Module Integration Branch:** `client-hub` (branched once directly from `redesign/inquiries-works-production-rebuild`)
   - **Sprint Sub-Branches:** `client-hub/sprint-0-...` through `client-hub/sprint-7-...` (each cut directly from latest `client-hub` only after its preceding dependent Sprint PR is manually merged).
2. **Mandatory Git Authorship Identity:** Every commit, branch push, and PR across all 8 Sprints MUST strictly use:
   - `Fenar7 <86710532+Fenar7@users.noreply.github.com>`
3. **Zero `feat` Policy on PR Titles & Branch Names:** PR titles, commit prefixes, and branch slugs MUST **NEVER** contain `feat`, `feat:`, `feat/`, or `feat(...)`.
4. **Zero-Auto-Merge Policy:** Every Sprint opens an **`OPEN`** Pull Request targeting `client-hub`. Agents are strictly forbidden from running `gh pr merge`, `git merge`, or fast-forwarding PR branches. Human CTO reviews and manually clicks **Merge** on GitHub.

### 2.2 Git Branching & PR Integration Topology

```mermaid
flowchart LR
    BASE["redesign/inquiries-works-production-rebuild (Base)"] -->|"git checkout -b client-hub"| HUB["client-hub (Main Integration Branch)"]

    HUB --> S0["client-hub/sprint-0-security-partition-firewall"]
    S0 -->|"PR #1 OPEN -> Manual Merge"| HUB

    HUB --> S1["client-hub/sprint-1-core-schema-tasks-rls"]
    S1 -->|"PR #2 OPEN -> Manual Merge"| HUB

    HUB --> S2["client-hub/sprint-2-identity-provisioning-killswitch"]
    S2 -->|"PR #3 OPEN -> Manual Merge"| HUB

    HUB --> S3["client-hub/sprint-3-admin-works-team-mydesk"]
    S3 -->|"PR #4 OPEN -> Manual Merge"| HUB

    HUB --> S4["client-hub/sprint-4-client-portal-hybrid-chat"]
    S4 -->|"PR #5 OPEN -> Manual Merge"| HUB

    HUB --> S5["client-hub/sprint-5-voice-notes-quota-drive-modal"]
    S5 -->|"PR #6 OPEN -> Manual Merge"| HUB

    HUB --> S6["client-hub/sprint-6-dlp-escalations-hub-inbox"]
    S6 -->|"PR #7 OPEN -> Manual Merge"| HUB

    HUB --> S7["client-hub/sprint-7-ops-e2e-cto-gate"]
    S7 -->|"PR #8 OPEN -> Manual Merge"| HUB

    HUB -->|"Full Staging QA + Final Release PR OPEN"| REL["Release PR: client-hub -> redesign/inquiries-works-production-rebuild"]
```

### 2.3 Canonical Engineering CLI Playbook

```bash
# STEP 1 (Run Once Before Sprint 0): Create Main Integration Branch 'client-hub'
git fetch origin
git checkout redesign/inquiries-works-production-rebuild
git pull origin redesign/inquiries-works-production-rebuild
git config user.name "Fenar7"
git config user.email "86710532+Fenar7@users.noreply.github.com"
git checkout -b client-hub
git push -u origin client-hub

# STEP 2 (Per-Sprint Execution Loop: X = 0..7)
git checkout client-hub
git pull origin client-hub
git checkout -b client-hub/sprint-<X>-<slug>

# Implement scoped files -> run verification & graph update
npm run test:boundaries
npm run typecheck
npm run test:unit
npm run test:rls
npx tsx scripts/verify-hub-sprint-<X>.ts
npx graphify update .

# Commit strictly as Fenar7 and push sub-branch
git status
git add <scoped-sprint-files>
git commit --author="Fenar7 <86710532+Fenar7@users.noreply.github.com>" -m "Client Hub Sprint <X>: <Concise Technical Summary>"
git push -u origin client-hub/sprint-<X>-<slug>

# Open PR targeting 'client-hub' (ZERO 'feat' in title, leave strictly OPEN)
gh pr create --base client-hub --head client-hub/sprint-<X>-<slug> \
  --title "Client Hub Sprint <X>: <Approved Non-Feat Title>" \
  --body-file docs/client_hub/pr_sprint_<X>.md

# STEP 3 (After Sprint 7 Manually Merges into client-hub & Full QA Passes)
git checkout client-hub && git pull origin client-hub
npm run test:all && npm run typecheck && npm run lint && npm run build && npm run test:e2e
gh pr create --base redesign/inquiries-works-production-rebuild --head client-hub \
  --title "Client Hub V1 Release: Post-Conversion Delivery Portal, Hybrid Channels & Governance" \
  --body-file docs/client_hub/cto_release_audit_report.md
```

---

## 3. Four-Tier Actor Model, Portal Partitioning & Daily Workflows

### 3.1 Four-Tier Authority & Confidentiality Matrix

| Tier / Role Key | Domain & Landing Route | Visibility & Commercial Access | Channel & Task Capabilities |
|---|---|---|---|
| **Tier 1: Super Admin** (`profiles.role = 'admin'`) | `internal_crm` $\rightarrow$ `/admin` + `/admin/works/[id]` + `/admin/hub-inbox` + `/hub/[projectCode]` | **Full global access** across CRM financials (`contract_value`, `leads`), DLP forensics, `#financials` channels, `super_admin_only` escalations, and audit logs. | Exclusive owner of **`Client Hub ON/OFF` Toggle**, Client Seat Provisioning (`client_primary` / `client_stakeholder`), Kill Switch, `#financials` access, channel reclassification (`reclassify_hub_channel`), and `manager_complaint` resolution. |
| **Tier 2: Project Manager** (`sales_manager` / `work_members.member_role = 'manager'`) | `internal_crm` $\rightarrow$ `/admin/works/[id]` & `/admin/hub-inbox` (assigned projects only) | Assigned projects via `hub_projects_safe` + standard `#general`/`#design`/`#development`, `#internal-ops`, and `direct_monitored` 1:1 threads. **BLOCKED (`0` rows / `42501`):** `#financials`, `super_admin_only` escalations, unassigned projects. | Enrolls Employees/Freelancers (`work_members` + expiry), manages `work_tasks`, toggles `is_client_visible` + writes `client_summary`, sends `direct_monitored` audit interventions, reviews `manager_and_admin` escalations, triggers `Redact PII`. |
| **Tier 3: Employee / Freelancer** (`employee` / `freelancer`) | `internal_crm` $\rightarrow$ `/admin/my-desk` **ONLY** | Isolated to assigned tasks (`work_tasks`) & permitted project channels (`public_project` matching discipline + `#internal-ops`). **BLOCKED:** CRM sidebar, `/admin/leads`, `/admin/deals`, `client_works`, `#financials`, client email/phone PII. | Updates assigned task status (`todo` $\rightarrow$ `in_progress` $\rightarrow$ `in_review` $\rightarrow$ `client_approval`), attaches Drive deliverables, posts internal notes, posts in permitted channels/DMs (always under DLP hard redaction & alias masking). |
| **Tier 4: External Client** (`role = 'client'`, `client_primary` or `client_stakeholder`) | `client_hub` $\rightarrow$ `/hub/[projectCode]` **ONLY** | Assigned `hub_enabled = true` projects via `hub_projects_safe` (zero `contract_value`, zero internal notes, masked staff aliases via `hub_participant_directory()`). `client_primary` gets `#financials` + escalations; `client_stakeholder` requires explicit grant. | Views live weighted progress, inspects deliverables, clicks **Approve Deliverable** or **Request Revision**, posts text / voice / Drive links / threads / reactions, initiates `direct_monitored` 1:1 chats, and files Escalation tickets (`ESC-XXXX`). |

### 3.2 End-to-End Lifecycle Workflow & Channel Visibility Architecture

```mermaid
flowchart TD
    L["Lead Converted -> client_works (hub_enabled = false default)"] --> SA["Super Admin Opens /admin/works/[id]"]
    SA -->|"Toggles Hub ON + Provisions Seat"| BOOT["RPC bootstrap_project_hub_channels() + Seat Provisioned (72h Expiry)"]
    BOOT --> MAIL["Custom SMTP Invite (notifications@hub.marcaubi.com) or CSPRNG 20-Char Temp Password"]
    PM["Assigned Manager Configures Squad (work_members) & work_tasks"] --> DELIV["Employee / Freelancer Logs into /admin/my-desk"]
    DELIV -->|"Moves Task -> client_approval + Attaches Drive Link"| SYNC["Trigger sync_client_work_progress() Updates Safe Progress %"]
    MAIL --> CL["Client Signs into /hub/[projectCode] (Domain Firewall Active)"]
    SYNC --> CL
    CL -->|"Approves / Requests Revision + Voice / Drive Chat"| RT["Private Broadcast Realtime (max 2 topics/tab)"]
    CL -->|"Files manager_complaint / billing_dispute"| ESC["hub_escalations (super_admin_only) - 0 Rows to Manager"]
    SA -->|"Revokes Access / Kill Switch"| KILL["hub_enabled=false + Realtime Eviction + Global signOut + Draft Wipe"]
```

```mermaid
flowchart TB
    subgraph Channels["Hybrid Channel Permissions Matrix (work_id)"]
        C1["#general / #design / #development (public_project)"]
        C2["#internal-ops (team_internal)"]
        C3["#financials (super_admin_client_only)"]
        C4["1:1 Monitored DM (direct_monitored)"]
    end

    U_SA["Super Admin (admin)"] -->|ALLOW| C1
    U_SA -->|ALLOW| C2
    U_SA -->|ALLOW| C3
    U_SA -->|ALLOW| C4

    U_PM["Assigned Manager (manager)"] -->|ALLOW| C1
    U_PM -->|ALLOW| C2
    U_PM -.->|"RLS DENY + 42501"| C3
    U_PM -->|"ALLOW (Audit + Intervene)"| C4

    U_ST["Staff / Freelancer (unexpired)"] -->|"Discipline Allow"| C1
    U_ST -->|"Discipline Allow"| C2
    U_ST -.->|"RLS DENY"| C3
    U_ST -->|"Own DM Only"| C4

    U_CP["Client Primary (client_primary)"] -->|ALLOW| C1
    U_CP -.->|"RLS DENY (0 rows)"| C2
    U_CP -->|ALLOW| C3
    U_CP -->|"Own DM Only"| C4

    U_CS["Client Stakeholder"] -->|ALLOW| C1
    U_CS -.->|"RLS DENY"| C2
    U_CS -.->|"DENY unless can_access_financials"| C3
```

---

## 4. Complete Feature Specifications & Business Invariants

### 4.1 Opt-In Client Hub Toggle, Provisioning & Kill Switch
- **Opt-In Default:** `public.client_works.hub_enabled` defaults strictly to `false`. Unactivated engagements never appear on `/hub`, never spawn channels, and emit zero client emails.
- **Atomic Bootstrap:** Enabling the toggle executes `public.bootstrap_project_hub_channels(p_work_id)` idempotently seeding `#general`, `#design`, `#development`, `#internal-ops` (`team_internal`), and `#financials` (`super_admin_client_only`).
- **Dual-Mode Client Credentialing:** Super Admin selects **`client_primary`** (automatic `#financials` + escalations) or **`client_stakeholder`** (isolated from `#financials` unless toggled ON), chooses **`20-char CSPRNG Temp Password`** (`72-hour` activation TTL in `client_temp_password_expires_at`, forced rotation at `/hub/reset-password`) or **`Magic Link`** via Custom SMTP (`notifications@hub.marcaubi.com`, bypassing Supabase Free Tier's `2 emails/hour` ceiling). All Auth provisioning uses two-phase creation with immediate `auth.admin.deleteUser` compensation if DB profile/seat insertion fails.
- **Instant Kill Switch:** Turning `hub_enabled = false` (or setting `work_members.status = 'revoked'`) executes four sequential defenses: (1) persists revocation in Postgres (releasing `FOR SHARE` insert locks cleanly so queued message inserts raise `42501`), (2) broadcasts `access_revoked` over `hub:project:{workId}` forcing active tabs to wipe `localStorage`/IndexedDB drafts and route to `/hub/unavailable` or `/hub/revoked`, (3) executes `adminClient.auth.admin.signOut(uid, 'global')` for any client holding zero remaining active `hub_enabled` engagements, and (4) writes immutable `hub_audit_logs` + `work_activities`.

### 4.2 Relational Tasks, Private Staff Notes & Deterministic Progress Sync
- **`work_tasks` & `hub_task_internal_notes`:** Milestones remain milestone rows in `client_works.milestones`, while granular subtasks live relationally in `public.work_tasks`. Staff internal technical critiques live in `public.hub_task_internal_notes` (RLS hard-denies `role = 'client'`).
- **Role-Locked Mutation Trigger (`guard_work_task_role_mutations`):** Employees/freelancers can update `status` (`todo`, `in_progress`, `in_review`, `client_approval`) and attach `deliverable_drive_url` **strictly on tasks where `assignee_id = auth.uid()`**, and can never self-approve (`client_approved`). Clients can transition **only** tasks where `is_client_visible = true AND status = 'client_approval'` to `client_approved` or `revision_requested` (posting an automated quoted milestone card into `#design`/`#development`/`#general`).
- **Deterministic Progress Formula (`compute_client_work_progress`):**
  > **`Progress % = clamp( round( ( SUM(w_m * r_m) / SUM(w_m) ) * 100 ), 0, 100 )`**
  > For each client-visible milestone `m` (`w_m` = milestone weight, defaulting to `100 / count(visible milestones)`): if `K_m > 0` client-visible subtasks exist in `work_tasks`, `r_m = COUNT(status IN ('completed', 'client_approved')) / K_m`; if `K_m = 0`, fallback ratio is `1.0` (`completed`), `0.5` (`in_progress` / `in_review`), else `0.0`. Both `client_works.client_progress_percent` and `hub_projects_safe.client_progress_percent` synchronize atomically via trigger.

### 4.3 Slack/Discord Hybrid Channels, Threads, Reactions & Revisions
- **Four Strictly Segregated Channel Types:** `public_project`, `team_internal` (agency only), `super_admin_client_only` (only Super Admin + authorized clients; Managers blocked at RLS + SQLSTATE `42501` trigger + separate `hub:channel:{id}` Realtime topic), and `direct_monitored` (`dm:{minUuid}:{maxUuid}` displaying non-dismissible **`Monitored by Project Manager · Quality & Audit Protected`** header + transparent PM **`Intervene`** `system_event` banner).
- **Single-Level Slack Threading:** Enforced at schema/trigger level (`parent_message_id` cannot reference another reply) with denormalized `reply_count`, `last_reply_at`, and top-5 `reply_participant_ids UUID[]`.
- **Immutability & Idempotency:** Raw `DELETE` is `REVOKE`d permanently on `hub_messages`, `hub_message_revisions`, `hub_escalations`, `hub_dlp_incidents`, and `hub_audit_logs`. Authors may edit or soft-delete within `15 minutes` ONLY when `dlp_flagged = false`; prior bodies snapshot into `hub_message_revisions`. Mobile double-taps deduplicate on `UNIQUE (channel_id, sender_id, client_nonce)`. Reactions reside in `hub_message_reactions` (`👍`, `✅`, `❤️`, `🔥`, `👀`, `🙌`) aggregated via single-pass `LATERAL jsonb_agg`.

### 4.4 Cross-Browser WhatsApp-Style Voice Messaging & `800 MB` Quota Lock
- **Codec Compatibility Ladder:** Evaluates `MediaRecorder.isTypeSupported` in strict Safari-first order: `audio/mp4;codecs=mp4a.40.2` $\rightarrow$ `audio/mp4` (`48 kbps`) $\rightarrow$ `audio/webm;codecs=opus` $\rightarrow$ `audio/ogg;codecs=opus` (`24 kbps`). Chromium `audio/webm` blobs undergo immediate header duration patching via **`fix-webm-duration`** using `performance.now()` elapsed milliseconds so `<audio preload="metadata">` never prints `Infinity:NaN`.
- **Capture-Time Waveform & IndexedDB Safety:** Unlocks `AudioContext` synchronously on click, samples `AnalyserNode` at `25 Hz`, downsamples to **exact 64 integer peaks (`0..100`)** — completely avoiding `decodeAudioData()` OOM crashes on mobile Safari. Flushes 1-second chunks into IndexedDB (`marca-hub-drafts`) hooking `visibilitychange` & `track.onended` so incoming phone calls preserve **`"Unsent Voice Draft"`**.
- **Quota & Magic-Byte Enforcement:** Caps at `120s` (`110s` red pulse warning) and `2.5 MB` (`2,621,440` bytes). Upload API ignores original filename, writes UUID path `{workId}/{channelId}/{uuid}.{ext}`, executes advisory-locked RPC `reserve_hub_media_slot()` (sweeps `> 10m` uncommitted slots, warns Super Admin at **`650 MiB` (`681,574,400 B`)**, hard-rejects `HTTP 413` at **`800 MiB` (`838,860,800 B`)** without interrupting text chat or Drive cards), and verifies the uploaded object's first `16` magic bytes (`ftyp`, `1A 45 DF A3`, `OggS`) deleting spoofed binaries (`SVG`/`HTML`/`JS`) immediately. Playback uses `300s` signed URLs with `X-Content-Type-Options: nosniff`, HTTP `206` Range streaming, and `1x / 1.5x / 2x` speed toggles.

```mermaid
sequenceDiagram
    actor User as Sender (iOS / Chrome)
    participant Browser as Voice / Drive Client
    participant API as /api/hub & Server Actions
    participant PG as Postgres Quota & DLP
    participant Storage as Supabase Storage (hub-media)

    User->>Browser: Tap Record Mic (Gesture Unlock)
    Browser->>Browser: AnalyserNode 25Hz -> 64 Peaks + 1s IndexedDB Flush
    User->>Browser: Stop (fix-webm-duration if WebM)
    Browser->>API: requestVoiceUploadSlotAction (mime, size <= 2.5MB)
    API->>PG: reserve_hub_media_slot() [Advisory Lock + 10m Sweep]
    alt Usage >= 800 MiB
        PG-->>API: HTTP 413 HUB_MEDIA_QUOTA_EXCEEDED
        API-->>Browser: Show Quota Lock (Text & Drive Stay Active)
    else Slot Reserved
        PG-->>API: reservation_id + signedUploadUrl (120s)
        Browser->>Storage: Direct PUT Audio Binary
        Browser->>API: sendHubMessageAction (client_nonce + voiceNoteId)
        API->>Storage: Verify First 16 Magic Bytes (ftyp / WebM / OggS)
        API->>PG: COMMIT hub_messages + Commit Usage -> Broadcast
    end
```

### 4.5 Google Drive Canonical Link Parser & Embedded Modal Viewer
- **Canonical URL Support (`parseGoogleDriveUrl`):** Strictly requires `https://drive.google.com` or `https://docs.google.com`, preserves `?resourcekey=...`, rejects embedded credentials/`javascript:`/`data:`, and rewrites `/file/d/`, `/open?id=`, `/uc?id=`, Docs `/document/d/`, Sheets `/spreadsheets/d/`, Slides `/presentation/d/`, and `/folders/` into `/preview`, `/embed`, or `/embeddedfolderview?id=...#list`.
- **Restricted `403` / Cookie-Wall Mitigation:** Server route `/api/hub/drive/unfurl` performs a `3s` `redirect: 'manual'` probe; redirects to `accounts.google.com` set `is_restricted_hint = true` and render **`Drive Link · Permission Sign-In Required`** instead of `"Google Drive: Sign-in"`. Focus-trapped `GoogleDrivePreviewModal` (`UnifiedModal.module.scss`) renders an **`<iframe>` WITHOUT a restrictive `sandbox` attribute** paired with a persistent top bar: **`Open in Google Drive ↗`** (`target="_blank" rel="noopener noreferrer"`), **`Copy Link`**, and **`Discuss in Thread`**.

### 4.6 Three-Layer Anti-Bypass DLP & Confidential Escalation SLA Desk
```mermaid
flowchart LR
    M["Composer Text / Filename / Drive Card"] --> L1["Layer 1: Live Client Nudge (HubComposerDlpBanner)"]
    L1 --> L2["Layer 2: Server Action NFKC + Zero-Width + Spelled Digit + [at] Classifier"]
    L2 --> WL{"Matches hub_dlp_whitelist?"}
    WL -->|"Yes (Brand Copy)"| ALLOW["Deliver Cleanly"]
    WL -->|"No Match (Contact Leak)"| ROLE{"Sender Role?"}
    ROLE -->|"Employee / Freelancer OR strict_client"| REDACT["Hard Redact Body + dlp_flagged=true + Lock Edits"]
    ROLE -->|"Client (flag_and_alert mode)"| FLAG["Deliver + Log hub_dlp_incidents Forensic Row"]
    REDACT --> L3["Layer 3: PG BEFORE INSERT Guard Trigger (Unicode Strip)"]
    FLAG --> L3
    L3 --> ALERT["Emit Realtime dlp_alert -> /admin/hub-inbox"]
```

```mermaid
stateDiagram-v2
    [*] --> submitted: Client Submits Ticket (ESC-1001+)
    [*] --> super_admin_locked: Category = manager_complaint / billing_dispute (Auto-Pinned!)
    submitted --> acknowledged: Manager / Super Admin Acknowledges (SLA Clock)
    super_admin_locked --> acknowledged: Super Admin ONLY Acknowledges
    acknowledged --> in_remediation: Remediation Plan Recorded
    in_remediation --> pending_verification: Fix Delivered -> Client Prompted
    pending_verification --> resolved: Client Confirms Closure
    pending_verification --> reopened: Client Rejects Fix -> Escalates SLA
    reopened --> in_remediation: Re-assigned Remediation
```

---

## 5. Editorial Luxury UI/UX Blueprints, Wireframes & Route Specs

### 5.1 Canonical Design Tokens & Layout Rules
- **Palette (`tokens.scss` + `hub-tokens.scss`):** Background Canvas `#f5f5f3` (`--bg-canvas`), Elevated Card Surface `#ffffff` (`--bg-surface`), Sub-Rail `#fbfbfa`, Primary Ink `#111111`, Secondary Ink `#454542`, Muted Label `#696965`, Signature Red CTA / Active Recording `#ea002a` (`#c40023` hover, `2px solid #9c001e` `:focus-visible`), Structural Border `1px solid #e7e7e4`. **Strictly prohibited:** generic `#2563eb` blue, dark-mode Discord black surfaces, decorative emojis in chrome, or unmotivated bento tiles.
- **Typography & Sizing:** Headings in `CircularXX`, Body copy `16px` in `Graphik`, Editorial KPIs in `Helvetica Neue`, all percentages/timers/durations/SLA countdowns in `font-variant-numeric: tabular-nums lining-nums`. Every interactive tap target `>= 44px × 44px`.

### 5.2 Screen Wireframes & Route Map
- **External Portal Routes (`/hub/*`):** `/hub/login` (clean split Editorial card + rate-limit banner), `/hub/reset-password` (72h forced password rotation), `/hub` (auto-routes to active project or project switcher), `/hub/[projectCode]` (3-pane desktop `280px` Left Rail | fluid `>= 520px` Stage | docked `380px` Right Drawer), `/hub/unavailable` & `/hub/revoked` (graceful eviction notices).
- **Internal Console Routes (`/admin/*`):**
  - `/admin/works/[id]` Upgrades: Header **`Hub Active` / `Hub Off`** semantic pill, **`Manage Client Hub`** CTA opening `480px` `HubProvisioningDrawer`, **`Open Hub Mirror`** client-preview mode, `SquadRosterPanel` (`work_members`), `WorkTasksAccordion` with private internal notes drawer.
  - `/admin/my-desk`: Standalone lightweight shell (`MyDeskLayout`) outside CRM navigation tabs — displays assigned tasks + Drive link attach + permitted channels (`0` CRM links, `0` financials).
  - `/admin/hub-inbox`: Unified moderation & Escalations desk across assigned projects (`DLP Redact`, `Intervene as PM`, SLA countdown cards, and Super-Admin-exclusive **`Confidential Executive Escalations`** section).

```mermaid
flowchart TB
    subgraph ClientPortal["/hub/[projectCode] — 3-Pane Editorial Luxury Workspace (1440px)"]
        L["Left Rail 280px (#f5f5f3): Project Code, 72% Bar, #general, #design, #development, Lock #financials, Monitored 1:1 DMs, Milestones & Escalate"]
        C["Center Stage (#ffffff, >=520px): Channel Header + Live Feed (LIMIT 50) + Voice 64-Bar Player + Drive Preview Card + Composer (DLP Banner + Mic + Drive URL + Send)"]
        R["Right Drawer 380px (#fbfbfa): Single-Level Thread Replies OR Milestone Deliverables (Approve / Request Revision) OR Escalation Ticket Detail"]
        L --- C --- R
    end
```

---
## 6. Complete PostgreSQL & Supabase Security DDL Specifications (Migrations 1–5)

> **Audited Compatibility Guarantees:**
> 1. `tests/rls/client-works-isolation.test.ts` asserts `pg_policies.qual` for `client_works_select_policy` retains `'creative_lead_id'`, `'tech_lead_id'`, and `'assigned_to'`. Migration 2 preserves these exact tokens wrapped inside `p.account_domain = 'internal_crm' AND p.role IN ('admin', 'sales_manager', 'sales_executive', 'viewer')`.
> 2. Column defaults on `public.profiles.allowed_tabs` apply *before* `BEFORE INSERT` triggers fire; `validate_client_isolation()` handles omitted defaults cleanly while rejecting explicit tab injection with SQLSTATE `23514`.
> 3. Every `SECURITY DEFINER` function pins `SET search_path = public, auth, pg_temp` (or `public, pg_temp`), and every RLS policy wraps `auth.uid()` inside `(SELECT auth.uid())` for PostgreSQL `initPlan` single-pass caching.

### 6.0 Relational Entity-Relationship & Free-Tier Budget Topology

```mermaid
erDiagram
    PROFILES ||--o{ WORK_MEMBERS : "scoped_membership"
    CLIENT_WORKS ||--|| HUB_PROJECTS_SAFE : "trigger_sync_stripped"
    CLIENT_WORKS ||--o{ WORK_MEMBERS : "project_squad"
    CLIENT_WORKS ||--o{ WORK_TASKS : "relational_tasks"
    WORK_TASKS ||--o{ HUB_TASK_INTERNAL_NOTES : "staff_only_notes"
    CLIENT_WORKS ||--o{ HUB_CHANNELS : "categorized_rooms"
    HUB_CHANNELS ||--o{ HUB_CHANNEL_MEMBERS : "acl_overrides"
    HUB_CHANNELS ||--o{ HUB_MESSAGES : "cursor_feed"
    HUB_MESSAGES ||--o{ HUB_MESSAGE_REVISIONS : "immutable_edits"
    HUB_MESSAGES ||--o{ HUB_MESSAGE_REACTIONS : "lateral_agg"
    HUB_MESSAGES ||--o| HUB_VOICE_NOTES : "storage_pointer"
    HUB_MESSAGES ||--o{ HUB_DRIVE_LINKS : "canonical_embed"
    HUB_CHANNELS ||--o{ HUB_DLP_INCIDENTS : "forensic_alerts"
    CLIENT_WORKS ||--o{ HUB_DLP_WHITELIST : "brand_copy_allow"
    CLIENT_WORKS ||--o{ HUB_ESCALATIONS : "sla_tickets"
    CLIENT_WORKS ||--o{ HUB_STORAGE_USAGE : "quota_800mb_lock"
```

```mermaid
flowchart LR
    subgraph FreeTier["Supabase Free-Tier Hard Ceilings"]
        DB["Database: 500 MB (Metadata & 64-int Peaks Only)"]
        ST["Storage: 1 GB Total -> 650 MiB Alert / 800 MiB Hard Lock"]
        RT["Realtime: 200 Sockets -> Max 2 Private Broadcast Topics/Tab"]
        SM["Auth Emails: 2/hr Default -> Bypassed via Custom SMTP"]
        KP["Auto-Pause: 7 Days Idle -> Prevented via 48h Keepalive Cron"]
    end
```

### 6.1 Migration 1 (`20261202000001_client_hub_identity_and_crm_isolation.sql`)
Covers: `public.profiles` role/domain extension, `client_temp_password_expires_at`, `validate_client_isolation()`, `is_super_admin()`, `is_active_crm_staff()`, hardened `profiles_update_policy` & `crm_team_directory`, and tightening `agency_settings`, `lead_sources`, and `funnel_statuses`.

```sql
BEGIN;

-- 1. Extend public.profiles roles, account_domain & 72h client temp-password expiry
DO $$
DECLARE
    v_conname TEXT;
BEGIN
    FOR v_conname IN
        SELECT c.conname
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
        WHERE c.conrelid = 'public.profiles'::regclass
          AND c.contype = 'c'
          AND a.attname = 'role'
    LOOP
        EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS %I', v_conname);
    END LOOP;
END $$;

ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS account_domain TEXT NOT NULL DEFAULT 'internal_crm',
    ADD COLUMN IF NOT EXISTS client_temp_password_expires_at TIMESTAMPTZ;

ALTER TABLE public.profiles
    DROP CONSTRAINT IF EXISTS chk_profiles_role,
    DROP CONSTRAINT IF EXISTS chk_profiles_account_domain,
    DROP CONSTRAINT IF EXISTS chk_profiles_role_domain_consistency,
    DROP CONSTRAINT IF EXISTS chk_profiles_client_isolation;

ALTER TABLE public.profiles
    ADD CONSTRAINT chk_profiles_role CHECK (
        role IN ('admin', 'sales_manager', 'sales_executive', 'viewer', 'employee', 'freelancer', 'client')
    ),
    ADD CONSTRAINT chk_profiles_account_domain CHECK (
        account_domain IN ('internal_crm', 'client_hub')
    ),
    ADD CONSTRAINT chk_profiles_role_domain_consistency CHECK (
        (role = 'client' AND account_domain = 'client_hub')
        OR (role <> 'client' AND account_domain = 'internal_crm')
    ),
    ADD CONSTRAINT chk_profiles_client_isolation CHECK (
        role <> 'client'
        OR (
            account_domain = 'client_hub'
            AND allowed_tabs = '{}'::TEXT[]
            AND feature_permissions = '{
                "can_view_financials": false,
                "can_export_data": false,
                "can_reassign_leads": false,
                "can_delete_records": false,
                "can_manage_team": false
            }'::jsonb
        )
    );

COMMENT ON COLUMN public.profiles.account_domain IS
    'Hard partition boundary separating internal agency personnel (internal_crm) from external portal clients (client_hub).';

CREATE INDEX IF NOT EXISTS idx_profiles_account_domain_role_status
    ON public.profiles (account_domain, role, status);

CREATE INDEX IF NOT EXISTS idx_profiles_active_clients
    ON public.profiles (id)
    WHERE role = 'client' AND status = 'active';

-- 2. Strict client & delivery-contributor isolation trigger
CREATE OR REPLACE FUNCTION public.validate_client_isolation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_locked_permissions CONSTANT JSONB := '{
        "can_view_financials": false,
        "can_export_data": false,
        "can_reassign_leads": false,
        "can_delete_records": false,
        "can_manage_team": false
    }'::jsonb;
    v_default_tabs CONSTANT TEXT[] := ARRAY['command_center', 'leads', 'deals', 'works', 'tasks']::TEXT[];
    v_has_elevated_feature BOOLEAN;
BEGIN
    v_has_elevated_feature := EXISTS (
        SELECT 1
        FROM jsonb_each_text(COALESCE(NEW.feature_permissions, '{}'::jsonb)) AS kv
        WHERE lower(btrim(kv.value)) = 'true'
    );

    IF NEW.role = 'client' THEN
        IF v_has_elevated_feature THEN
            RAISE EXCEPTION 'Client Isolation Violation: External client profiles cannot hold elevated feature_permissions.'
                USING ERRCODE = '23514';
        END IF;

        IF TG_OP = 'INSERT' THEN
            IF NEW.allowed_tabs IS NOT NULL
               AND NEW.allowed_tabs <> '{}'::TEXT[]
               AND NEW.allowed_tabs <> v_default_tabs THEN
                RAISE EXCEPTION 'Client Isolation Violation: External client profiles must have empty allowed_tabs ({}).'
                    USING ERRCODE = '23514';
            END IF;

            NEW.account_domain := 'client_hub';
            NEW.allowed_tabs := '{}'::TEXT[];
            NEW.feature_permissions := v_locked_permissions;
        ELSE
            IF OLD.role = 'client' THEN
                IF NEW.account_domain IS DISTINCT FROM 'client_hub'
                   OR NEW.allowed_tabs IS DISTINCT FROM '{}'::TEXT[]
                   OR NEW.feature_permissions IS DISTINCT FROM v_locked_permissions THEN
                    RAISE EXCEPTION 'Client Isolation Violation: External client isolation invariants cannot be relaxed.'
                        USING ERRCODE = '23514';
                END IF;
            ELSE
                IF (NEW.allowed_tabs IS DISTINCT FROM OLD.allowed_tabs AND NEW.allowed_tabs <> '{}'::TEXT[]) THEN
                    RAISE EXCEPTION 'Client Isolation Violation: Cannot grant CRM allowed_tabs while transitioning to client role.'
                        USING ERRCODE = '23514';
                END IF;
                NEW.account_domain := 'client_hub';
                NEW.allowed_tabs := '{}'::TEXT[];
                NEW.feature_permissions := v_locked_permissions;
            END IF;
        END IF;

        RETURN NEW;
    END IF;

    NEW.account_domain := 'internal_crm';

    -- Delivery-only internal roles (employee / freelancer) must never receive CRM pipeline tabs or financial flags
    IF NEW.role IN ('employee', 'freelancer') THEN
        IF v_has_elevated_feature THEN
            RAISE EXCEPTION 'Delivery Role Isolation Violation: employee/freelancer roles cannot hold CRM feature_permissions.'
                USING ERRCODE = '23514';
        END IF;

        IF TG_OP = 'INSERT' THEN
            IF NEW.allowed_tabs IS NOT NULL
               AND NEW.allowed_tabs <> '{}'::TEXT[]
               AND NEW.allowed_tabs <> v_default_tabs THEN
                RAISE EXCEPTION 'Delivery Role Isolation Violation: employee/freelancer profiles cannot hold CRM allowed_tabs.'
                    USING ERRCODE = '23514';
            END IF;
            NEW.allowed_tabs := '{}'::TEXT[];
            NEW.feature_permissions := v_locked_permissions;
        ELSE
            IF OLD.role IN ('employee', 'freelancer') THEN
                IF NEW.allowed_tabs IS DISTINCT FROM '{}'::TEXT[]
                   OR NEW.feature_permissions IS DISTINCT FROM v_locked_permissions THEN
                    RAISE EXCEPTION 'Delivery Role Isolation Violation: Cannot grant CRM tabs or feature flags to delivery contributors.'
                        USING ERRCODE = '23514';
                END IF;
            ELSE
                NEW.allowed_tabs := '{}'::TEXT[];
                NEW.feature_permissions := v_locked_permissions;
            END IF;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_client_isolation ON public.profiles;
CREATE TRIGGER trg_validate_client_isolation
    BEFORE INSERT OR UPDATE ON public.profiles
    FOR EACH ROW
    EXECUTE FUNCTION public.validate_client_isolation();

-- 3. Authoritative STABLE SECURITY DEFINER base identity helpers
CREATE OR REPLACE FUNCTION public.is_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.role = 'admin'
          AND p.account_domain = 'internal_crm'
    );
$$;

REVOKE ALL ON FUNCTION public.is_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_super_admin() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.is_active_crm_staff()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND p.role IN ('admin', 'sales_manager', 'sales_executive', 'viewer')
    );
$$;

REVOKE ALL ON FUNCTION public.is_active_crm_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_active_crm_staff() TO authenticated, service_role;

-- 4. Harden profiles_update_policy & crm_team_directory
DROP POLICY IF EXISTS "profiles_update_policy" ON public.profiles;
CREATE POLICY "profiles_update_policy" ON public.profiles
FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (
        id = (SELECT auth.uid())
        AND (SELECT p.status FROM public.profiles p WHERE p.id = (SELECT auth.uid())) = 'active'
    )
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (
        id = (SELECT auth.uid())
        AND (SELECT p.status FROM public.profiles p WHERE p.id = (SELECT auth.uid())) = 'active'
        AND role = (SELECT p.role FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND account_domain = (SELECT p.account_domain FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND status = (SELECT p.status FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND allowed_tabs = (SELECT p.allowed_tabs FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND feature_permissions = (SELECT p.feature_permissions FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND must_change_password = (SELECT p.must_change_password FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
    )
);

CREATE OR REPLACE VIEW public.crm_team_directory
WITH (security_barrier = true, security_invoker = false)
AS
SELECT id, full_name, role, avatar_url
FROM public.profiles
WHERE status = 'active'
  AND account_domain = 'internal_crm'
  AND role IN ('admin', 'sales_manager', 'sales_executive', 'viewer', 'employee', 'freelancer')
  AND (SELECT public.is_active_crm_staff());

REVOKE ALL ON public.crm_team_directory FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.crm_team_directory TO authenticated;

-- 5. Lock CRM reference & settings tables away from client/employee/freelancer roles
DROP POLICY IF EXISTS "agency_settings_select_policy" ON public.agency_settings;
CREATE POLICY "agency_settings_select_policy" ON public.agency_settings
FOR SELECT TO authenticated
USING ((SELECT public.is_active_crm_staff()));

DROP POLICY IF EXISTS "sources_select_all" ON public.lead_sources;
CREATE POLICY "sources_select_all" ON public.lead_sources
FOR SELECT TO authenticated
USING ((SELECT public.is_active_crm_staff()));

DROP POLICY IF EXISTS "statuses_select_all" ON public.funnel_statuses;
CREATE POLICY "statuses_select_all" ON public.funnel_statuses
FOR SELECT TO authenticated
USING ((SELECT public.is_active_crm_staff()));

-- 6. Extend team_audit_logs action whitelist for Client Hub credential lifecycle
ALTER TABLE public.team_audit_logs DROP CONSTRAINT IF EXISTS chk_team_audit_actions;
ALTER TABLE public.team_audit_logs DROP CONSTRAINT IF EXISTS team_audit_logs_action_check;
ALTER TABLE public.team_audit_logs
    ADD CONSTRAINT chk_team_audit_actions CHECK (action IN (
        'user_created',
        'role_changed',
        'user_suspended',
        'user_activated',
        'leads_bulk_reassigned',
        'password_reset_dispatched',
        'password_reset_completed',
        'permissions_updated',
        'update_agency_settings',
        'user_login',
        'sessions_revoked',
        'client_hub_provisioned',
        'client_hub_revoked',
        'hub_toggled',
        'hub_seat_provisioned',
        'hub_seat_revoked',
        'hub_kill_switch'
    ));

COMMIT;
```

### 6.2 Migration 2 (`20261202000002_client_hub_projects_safe_members_tasks.sql`)
Covers: `public.client_works` extension + strict CRM-only RLS, trigger-synced `public.hub_projects_safe`, `public.work_members`, `public.work_tasks` (including `brand_assets_meta`), `public.hub_task_internal_notes`, and deterministic `public.sync_client_work_progress()`.

```sql
BEGIN;

-- 1. Extend public.client_works with Client Hub governance, DLP mode & deterministic progress
ALTER TABLE public.client_works
    ADD COLUMN IF NOT EXISTS hub_enabled BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS hub_enabled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS hub_enabled_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS dlp_client_mode TEXT NOT NULL DEFAULT 'flag_and_alert',
    ADD COLUMN IF NOT EXISTS client_progress_percent SMALLINT NOT NULL DEFAULT 0;

ALTER TABLE public.client_works
    DROP CONSTRAINT IF EXISTS chk_client_works_progress_range,
    DROP CONSTRAINT IF EXISTS chk_client_works_dlp_client_mode;

ALTER TABLE public.client_works
    ADD CONSTRAINT chk_client_works_progress_range CHECK (client_progress_percent BETWEEN 0 AND 100),
    ADD CONSTRAINT chk_client_works_dlp_client_mode CHECK (dlp_client_mode IN ('hard_redact', 'flag_and_alert'));

CREATE INDEX IF NOT EXISTS idx_client_works_hub_enabled
    ON public.client_works (id, project_code)
    WHERE hub_enabled = true AND archived_at IS NULL;

REVOKE ALL ON public.client_works FROM PUBLIC, anon;

DROP POLICY IF EXISTS "client_works_select_policy" ON public.client_works;
CREATE POLICY "client_works_select_policy" ON public.client_works
FOR SELECT TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND p.role IN ('admin', 'sales_manager', 'sales_executive', 'viewer')
          AND (
              p.role IN ('admin', 'sales_manager', 'viewer')
              OR client_works.account_lead_id = p.id
              OR client_works.creative_lead_id = p.id
              OR client_works.tech_lead_id = p.id
              OR EXISTS (
                  SELECT 1
                  FROM public.leads AS l
                  WHERE l.id = client_works.lead_id
                    AND l.assigned_to = p.id
              )
          )
    )
);

DROP POLICY IF EXISTS "client_works_insert_policy" ON public.client_works;
CREATE POLICY "client_works_insert_policy" ON public.client_works
FOR INSERT TO authenticated
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND p.role IN ('admin', 'sales_manager')
    )
);

DROP POLICY IF EXISTS "client_works_update_policy" ON public.client_works;
CREATE POLICY "client_works_update_policy" ON public.client_works
FOR UPDATE TO authenticated
USING (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND (
              p.role IN ('admin', 'sales_manager')
              OR (
                  p.role = 'sales_executive'
                  AND (
                      p.id = client_works.account_lead_id
                      OR p.id = client_works.creative_lead_id
                      OR p.id = client_works.tech_lead_id
                  )
              )
          )
    )
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.profiles AS p
        WHERE p.id = (SELECT auth.uid())
          AND p.status = 'active'
          AND p.account_domain = 'internal_crm'
          AND (
              p.role IN ('admin', 'sales_manager')
              OR (
                  p.role = 'sales_executive'
                  AND (
                      p.id = client_works.account_lead_id
                      OR p.id = client_works.creative_lead_id
                      OR p.id = client_works.tech_lead_id
                  )
              )
          )
    )
);

DROP POLICY IF EXISTS "client_works_delete_policy" ON public.client_works;
CREATE POLICY "client_works_delete_policy" ON public.client_works
FOR DELETE TO authenticated
USING ((SELECT public.is_super_admin()));

DROP POLICY IF EXISTS "work_activities_select_policy" ON public.work_activities;
CREATE POLICY "work_activities_select_policy" ON public.work_activities
FOR SELECT TO authenticated
USING (
    (SELECT public.is_active_crm_staff())
    AND EXISTS (
        SELECT 1
        FROM public.client_works AS cw
        WHERE cw.id = work_activities.work_id
    )
);

-- 2. Stripped Read Projection: public.hub_projects_safe (NEVER exposes contract_value, lead_id, or notes)
CREATE TABLE IF NOT EXISTS public.hub_projects_safe (
    work_id UUID PRIMARY KEY REFERENCES public.client_works(id) ON DELETE CASCADE,
    project_code TEXT NOT NULL UNIQUE,
    client_display_name TEXT NOT NULL,
    company TEXT,
    service_scope TEXT NOT NULL,
    delivery_stage TEXT NOT NULL CHECK (
        delivery_stage IN ('kickoff', 'strategy', 'design_ui_ux', 'development', 'review_qa', 'delivered')
    ),
    health_status TEXT NOT NULL CHECK (
        health_status IN ('on_track', 'at_risk', 'blocked', 'completed')
    ),
    client_progress_percent SMALLINT NOT NULL DEFAULT 0 CHECK (client_progress_percent BETWEEN 0 AND 100),
    hub_enabled BOOLEAN NOT NULL DEFAULT false,
    dlp_client_mode TEXT NOT NULL DEFAULT 'flag_and_alert' CHECK (dlp_client_mode IN ('hard_redact', 'flag_and_alert')),
    hub_enabled_at TIMESTAMPTZ,
    milestones JSONB NOT NULL DEFAULT '[]'::jsonb,
    deliverables_url TEXT,
    kickoff_date DATE NOT NULL,
    target_delivery_date DATE,
    archived_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hub_projects_safe_code ON public.hub_projects_safe (project_code);
CREATE INDEX IF NOT EXISTS idx_hub_projects_safe_active_hub ON public.hub_projects_safe (hub_enabled, archived_at, updated_at DESC);

REVOKE ALL ON public.hub_projects_safe FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.hub_projects_safe TO authenticated;

CREATE OR REPLACE FUNCTION public.guard_client_works_hub_toggle()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    IF (TG_OP = 'INSERT' AND NEW.hub_enabled = true)
       OR (TG_OP = 'UPDATE' AND (NEW.hub_enabled IS DISTINCT FROM OLD.hub_enabled OR NEW.dlp_client_mode IS DISTINCT FROM OLD.dlp_client_mode)) THEN
        IF current_setting('role', true) IN ('authenticated', 'anon')
           AND NOT public.is_super_admin() THEN
            RAISE EXCEPTION 'Only Super Admin may enable, disable, or change DLP mode for Client Hub access.'
                USING ERRCODE = '42501';
        END IF;

        IF NEW.hub_enabled = true AND (TG_OP = 'INSERT' OR NOT COALESCE(OLD.hub_enabled, false)) THEN
            NEW.hub_enabled_at := timezone('utc'::text, now());
            NEW.hub_enabled_by := COALESCE(auth.uid(), NEW.hub_enabled_by);
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_client_works_hub_toggle ON public.client_works;
CREATE TRIGGER trg_guard_client_works_hub_toggle
    BEFORE INSERT OR UPDATE OF hub_enabled, dlp_client_mode ON public.client_works
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_client_works_hub_toggle();

CREATE OR REPLACE FUNCTION public.sync_hub_projects_safe()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sanitized_milestones JSONB := '[]'::jsonb;
BEGIN
    IF TG_OP = 'DELETE' THEN
        DELETE FROM public.hub_projects_safe WHERE work_id = OLD.id;
        RETURN OLD;
    END IF;

    IF NEW.is_sample THEN
        DELETE FROM public.hub_projects_safe WHERE work_id = NEW.id;
        RETURN NEW;
    END IF;

    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'id', m->>'id',
                'title', m->>'title',
                'status', COALESCE(m->>'status', 'pending'),
                'weight_percent', m->'weight_percent',
                'due_date', m->'due_date',
                'completed_at', m->'completed_at',
                'deliverable_url', m->'deliverable_url'
            )
            ORDER BY ord
        ),
        '[]'::jsonb
    )
    INTO v_sanitized_milestones
    FROM jsonb_array_elements(COALESCE(NEW.milestones, '[]'::jsonb)) WITH ORDINALITY AS t(m, ord)
    WHERE COALESCE((m->>'is_client_visible')::boolean, true) = true;

    INSERT INTO public.hub_projects_safe (
        work_id, project_code, client_display_name, company, service_scope,
        delivery_stage, health_status, client_progress_percent, hub_enabled, dlp_client_mode,
        hub_enabled_at, milestones, deliverables_url, kickoff_date,
        target_delivery_date, archived_at, created_at, updated_at
    ) VALUES (
        NEW.id, NEW.project_code, COALESCE(NULLIF(btrim(NEW.company), ''), NEW.client_name),
        NEW.company, NEW.service_scope, NEW.delivery_stage, NEW.health_status,
        NEW.client_progress_percent, NEW.hub_enabled, NEW.dlp_client_mode,
        NEW.hub_enabled_at, v_sanitized_milestones, NEW.deliverables_url, NEW.kickoff_date,
        NEW.target_delivery_date, NEW.archived_at, NEW.created_at, NEW.updated_at
    )
    ON CONFLICT (work_id) DO UPDATE SET
        project_code = EXCLUDED.project_code,
        client_display_name = EXCLUDED.client_display_name,
        company = EXCLUDED.company,
        service_scope = EXCLUDED.service_scope,
        delivery_stage = EXCLUDED.delivery_stage,
        health_status = EXCLUDED.health_status,
        client_progress_percent = EXCLUDED.client_progress_percent,
        hub_enabled = EXCLUDED.hub_enabled,
        dlp_client_mode = EXCLUDED.dlp_client_mode,
        hub_enabled_at = EXCLUDED.hub_enabled_at,
        milestones = EXCLUDED.milestones,
        deliverables_url = EXCLUDED.deliverables_url,
        kickoff_date = EXCLUDED.kickoff_date,
        target_delivery_date = EXCLUDED.target_delivery_date,
        archived_at = EXCLUDED.archived_at,
        updated_at = EXCLUDED.updated_at;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_hub_projects_safe ON public.client_works;
CREATE TRIGGER trg_sync_hub_projects_safe
    AFTER INSERT OR UPDATE OR DELETE ON public.client_works
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_hub_projects_safe();

INSERT INTO public.hub_projects_safe (
    work_id, project_code, client_display_name, company, service_scope,
    delivery_stage, health_status, client_progress_percent, hub_enabled, dlp_client_mode,
    hub_enabled_at, milestones, deliverables_url, kickoff_date,
    target_delivery_date, archived_at, created_at, updated_at
)
SELECT
    cw.id, cw.project_code, COALESCE(NULLIF(btrim(cw.company), ''), cw.client_name),
    cw.company, cw.service_scope, cw.delivery_stage, cw.health_status,
    cw.client_progress_percent, cw.hub_enabled, cw.dlp_client_mode, cw.hub_enabled_at,
    COALESCE((
        SELECT jsonb_agg(
            jsonb_build_object(
                'id', m->>'id', 'title', m->>'title',
                'status', COALESCE(m->>'status', 'pending'),
                'weight_percent', m->'weight_percent', 'due_date', m->'due_date',
                'completed_at', m->'completed_at', 'deliverable_url', m->'deliverable_url'
            ) ORDER BY ord
        )
        FROM jsonb_array_elements(COALESCE(cw.milestones, '[]'::jsonb)) WITH ORDINALITY AS t(m, ord)
        WHERE COALESCE((m->>'is_client_visible')::boolean, true) = true
    ), '[]'::jsonb),
    cw.deliverables_url, cw.kickoff_date, cw.target_delivery_date, cw.archived_at, cw.created_at, cw.updated_at
FROM public.client_works AS cw
WHERE cw.is_sample = false
ON CONFLICT (work_id) DO NOTHING;

-- 3. Project Enrollment & RBAC Roster: public.work_members
CREATE TABLE IF NOT EXISTS public.work_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    member_role TEXT NOT NULL CHECK (
        member_role IN ('manager', 'employee', 'freelancer', 'client_primary', 'client_stakeholder')
    ),
    discipline_tag TEXT CHECK (
        discipline_tag IS NULL OR discipline_tag IN ('general', 'design', 'development', 'qa', 'strategy', 'ops')
    ),
    public_display_alias TEXT NOT NULL CHECK (length(btrim(public_display_alias)) BETWEEN 2 AND 80),
    can_access_financials BOOLEAN NOT NULL DEFAULT false,
    can_direct_message_client BOOLEAN NOT NULL DEFAULT false,
    can_file_escalations BOOLEAN NOT NULL DEFAULT false,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'expired', 'revoked')),
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ,
    revoked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    invited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT uq_work_members_work_user UNIQUE (work_id, user_id),
    CONSTRAINT chk_work_members_financials_client_only CHECK (
        NOT can_access_financials OR member_role IN ('client_primary', 'client_stakeholder')
    ),
    CONSTRAINT chk_work_members_dm_staff_only CHECK (
        NOT can_direct_message_client OR member_role IN ('manager', 'employee', 'freelancer')
    ),
    CONSTRAINT chk_work_members_escalations_client_only CHECK (
        NOT can_file_escalations OR member_role IN ('client_primary', 'client_stakeholder')
    ),
    CONSTRAINT chk_work_members_revoked_consistency CHECK (
        (status = 'revoked') = (revoked_at IS NOT NULL)
    )
);

CREATE INDEX IF NOT EXISTS idx_work_members_user_active_expiry ON public.work_members (user_id, work_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_work_members_work_role_status ON public.work_members (work_id, member_role, status);

DROP TRIGGER IF EXISTS trg_work_members_updated_at ON public.work_members;
CREATE TRIGGER trg_work_members_updated_at BEFORE UPDATE ON public.work_members FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.validate_work_member_profile_match()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_profile_role TEXT;
    v_profile_domain TEXT;
BEGIN
    SELECT p.role, p.account_domain INTO v_profile_role, v_profile_domain FROM public.profiles AS p WHERE p.id = NEW.user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Target user profile does not exist.' USING ERRCODE = '23503'; END IF;

    IF NEW.member_role IN ('client_primary', 'client_stakeholder') THEN
        IF v_profile_role <> 'client' OR v_profile_domain <> 'client_hub' THEN
            RAISE EXCEPTION 'Client seat must reference an account with role=client and account_domain=client_hub.' USING ERRCODE = '23514';
        END IF;
        IF NEW.member_role = 'client_primary' THEN
            NEW.can_access_financials := true;
            NEW.can_file_escalations := true;
        END IF;
        NEW.can_direct_message_client := false;
    ELSE
        IF v_profile_domain <> 'internal_crm' OR v_profile_role = 'client' THEN
            RAISE EXCEPTION 'Staff/Manager seat must reference an internal_crm profile.' USING ERRCODE = '23514';
        END IF;
        IF NEW.member_role = 'manager' AND v_profile_role NOT IN ('admin', 'sales_manager') THEN
            RAISE EXCEPTION 'Project Manager membership requires an admin or sales_manager profile.' USING ERRCODE = '23514';
        END IF;
        IF NEW.member_role IN ('employee', 'freelancer') AND v_profile_role NOT IN ('admin', 'sales_manager', 'employee', 'freelancer') THEN
            RAISE EXCEPTION 'Contributor membership cannot be assigned to viewer or client roles.' USING ERRCODE = '23514';
        END IF;
        NEW.can_access_financials := false;
        NEW.can_file_escalations := false;
    END IF;

    IF NEW.status = 'revoked' AND NEW.revoked_at IS NULL THEN
        NEW.revoked_at := timezone('utc'::text, now());
        NEW.revoked_by := COALESCE(auth.uid(), NEW.revoked_by);
    ELSIF NEW.status <> 'revoked' THEN
        NEW.revoked_at := NULL;
        NEW.revoked_by := NULL;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_validate_work_member_profile_match ON public.work_members;
CREATE TRIGGER trg_validate_work_member_profile_match BEFORE INSERT OR UPDATE ON public.work_members FOR EACH ROW EXECUTE FUNCTION public.validate_work_member_profile_match();

-- 4. Relational Tasks & Internal Notes
CREATE TABLE IF NOT EXISTS public.work_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    milestone_id TEXT NOT NULL CHECK (length(btrim(milestone_id)) BETWEEN 1 AND 64),
    assignee_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
    description TEXT CHECK (description IS NULL OR octet_length(description) <= 8000),
    status TEXT NOT NULL DEFAULT 'todo' CHECK (
        status IN ('todo', 'in_progress', 'in_review', 'client_approval', 'revision_requested', 'client_approved', 'completed')
    ),
    is_client_visible BOOLEAN NOT NULL DEFAULT true,
    client_summary TEXT CHECK (client_summary IS NULL OR length(btrim(client_summary)) <= 500),
    deliverable_drive_url TEXT CHECK (
        deliverable_drive_url IS NULL OR deliverable_drive_url ~* '^https://(drive|docs)\.google\.com/'
    ),
    brand_assets_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
    revision_feedback TEXT CHECK (revision_feedback IS NULL OR length(btrim(revision_feedback)) <= 2000),
    client_approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    client_approved_at TIMESTAMPTZ,
    sort_order INT NOT NULL DEFAULT 0,
    due_date DATE,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT uq_work_tasks_id_work UNIQUE (id, work_id)
);

CREATE INDEX IF NOT EXISTS idx_work_tasks_work_milestone_order ON public.work_tasks (work_id, milestone_id, sort_order, created_at);
CREATE INDEX IF NOT EXISTS idx_work_tasks_assignee_status ON public.work_tasks (assignee_id, status) WHERE assignee_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_work_tasks_client_progress ON public.work_tasks (work_id, milestone_id, status) WHERE is_client_visible = true;

DROP TRIGGER IF EXISTS trg_work_tasks_updated_at ON public.work_tasks;
CREATE TRIGGER trg_work_tasks_updated_at BEFORE UPDATE ON public.work_tasks FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE TABLE IF NOT EXISTS public.hub_task_internal_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL,
    work_id UUID NOT NULL,
    author_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    internal_note TEXT NOT NULL CHECK (length(btrim(internal_note)) BETWEEN 1 AND 4000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_task_internal_notes_task_work FOREIGN KEY (task_id, work_id) REFERENCES public.work_tasks(id, work_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_hub_task_internal_notes_task_created ON public.hub_task_internal_notes (task_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_task_internal_notes_work_created ON public.hub_task_internal_notes (work_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_hub_task_internal_notes_updated_at ON public.hub_task_internal_notes;
CREATE TRIGGER trg_hub_task_internal_notes_updated_at BEFORE UPDATE ON public.hub_task_internal_notes FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.guard_work_task_role_mutations()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_member_role TEXT;
BEGIN
    IF NEW.status IN ('completed', 'client_approved') AND NEW.completed_at IS NULL THEN
        NEW.completed_at := timezone('utc'::text, now());
    ELSIF NEW.status NOT IN ('completed', 'client_approved') THEN
        NEW.completed_at := NULL;
    END IF;

    IF NEW.status = 'client_approved' AND NEW.client_approved_at IS NULL THEN
        NEW.client_approved_at := timezone('utc'::text, now());
        NEW.client_approved_by := COALESCE(v_uid, NEW.client_approved_by);
    END IF;

    IF current_setting('role', true) NOT IN ('authenticated', 'anon') OR public.is_super_admin() THEN
        RETURN NEW;
    END IF;

    SELECT wm.member_role INTO v_member_role
    FROM public.work_members AS wm
    WHERE wm.work_id = NEW.work_id AND wm.user_id = v_uid AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now());

    IF v_member_role = 'manager' THEN
        RETURN NEW;
    ELSIF v_member_role IN ('employee', 'freelancer') THEN
        IF OLD.work_id IS DISTINCT FROM NEW.work_id OR OLD.milestone_id IS DISTINCT FROM NEW.milestone_id
           OR OLD.assignee_id IS DISTINCT FROM NEW.assignee_id OR OLD.title IS DISTINCT FROM NEW.title
           OR OLD.is_client_visible IS DISTINCT FROM NEW.is_client_visible OR OLD.client_summary IS DISTINCT FROM NEW.client_summary
           OR OLD.brand_assets_meta IS DISTINCT FROM NEW.brand_assets_meta OR OLD.due_date IS DISTINCT FROM NEW.due_date THEN
            RAISE EXCEPTION 'Contributors may only update task progress status and deliverable links.' USING ERRCODE = '42501';
        END IF;
        IF NEW.status IN ('client_approved', 'completed') AND OLD.status IS DISTINCT FROM NEW.status THEN
            RAISE EXCEPTION 'Contributors cannot self-approve deliverables; move task to client_approval or in_review.' USING ERRCODE = '42501';
        END IF;
    ELSIF v_member_role IN ('client_primary', 'client_stakeholder') THEN
        IF NOT OLD.is_client_visible OR OLD.status <> 'client_approval' THEN
            RAISE EXCEPTION 'Clients may only review visible tasks awaiting client_approval.' USING ERRCODE = '42501';
        END IF;
        IF NEW.status NOT IN ('client_approved', 'revision_requested') THEN
            RAISE EXCEPTION 'Client review must transition task to client_approved or revision_requested.' USING ERRCODE = '23514';
        END IF;
        IF OLD.work_id IS DISTINCT FROM NEW.work_id OR OLD.milestone_id IS DISTINCT FROM NEW.milestone_id
           OR OLD.assignee_id IS DISTINCT FROM NEW.assignee_id OR OLD.title IS DISTINCT FROM NEW.title
           OR OLD.description IS DISTINCT FROM NEW.description OR OLD.is_client_visible IS DISTINCT FROM NEW.is_client_visible
           OR OLD.client_summary IS DISTINCT FROM NEW.client_summary OR OLD.deliverable_drive_url IS DISTINCT FROM NEW.deliverable_drive_url
           OR OLD.brand_assets_meta IS DISTINCT FROM NEW.brand_assets_meta OR OLD.due_date IS DISTINCT FROM NEW.due_date THEN
            RAISE EXCEPTION 'Clients cannot alter internal task metadata during deliverable sign-off.' USING ERRCODE = '42501';
        END IF;
    ELSE
        RAISE EXCEPTION 'Forbidden task mutation' USING ERRCODE = '42501';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_work_task_role_mutations ON public.work_tasks;
CREATE TRIGGER trg_guard_work_task_role_mutations BEFORE UPDATE ON public.work_tasks FOR EACH ROW EXECUTE FUNCTION public.guard_work_task_role_mutations();

-- 5. Deterministic Progress Synchronization
CREATE OR REPLACE FUNCTION public.compute_client_work_progress(p_work_id UUID, p_milestones JSONB)
RETURNS SMALLINT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_visible_milestone_count INT := 0;
    v_total_weight NUMERIC := 0;
    v_weighted_done NUMERIC := 0;
    v_task_total INT := 0;
    v_task_done INT := 0;
    v_percent INT := 0;
BEGIN
    SELECT count(*)::INT INTO v_visible_milestone_count
    FROM jsonb_array_elements(COALESCE(p_milestones, '[]'::jsonb)) AS m
    WHERE COALESCE((m->>'is_client_visible')::boolean, true) = true
      AND nullif(btrim(m->>'id'), '') IS NOT NULL;

    IF v_visible_milestone_count > 0 THEN
        WITH visible_milestones AS (
            SELECT
                btrim(m->>'id') AS milestone_id,
                COALESCE(m->>'status', 'pending') AS milestone_status,
                GREATEST(COALESCE(NULLIF(btrim(m->>'weight_percent'), '')::NUMERIC, 100.0 / v_visible_milestone_count), 0::NUMERIC) AS weight
            FROM jsonb_array_elements(COALESCE(p_milestones, '[]'::jsonb)) AS m
            WHERE COALESCE((m->>'is_client_visible')::boolean, true) = true
              AND nullif(btrim(m->>'id'), '') IS NOT NULL
        ),
        milestone_task_stats AS (
            SELECT wt.milestone_id, count(*)::INT AS total_visible,
                   count(*) FILTER (WHERE wt.status IN ('completed', 'client_approved'))::INT AS done_visible
            FROM public.work_tasks AS wt
            WHERE wt.work_id = p_work_id AND wt.is_client_visible = true
            GROUP BY wt.milestone_id
        ),
        scored AS (
            SELECT vm.weight,
                CASE
                    WHEN COALESCE(mts.total_visible, 0) > 0 THEN mts.done_visible::NUMERIC / mts.total_visible::NUMERIC
                    WHEN vm.milestone_status = 'completed' THEN 1.0::NUMERIC
                    WHEN vm.milestone_status IN ('in_progress', 'in_review') THEN 0.5::NUMERIC
                    ELSE 0.0::NUMERIC
                END AS ratio
            FROM visible_milestones AS vm
            LEFT JOIN milestone_task_stats AS mts ON mts.milestone_id = vm.milestone_id
        )
        SELECT COALESCE(sum(weight), 0::NUMERIC), COALESCE(sum(weight * ratio), 0::NUMERIC)
        INTO v_total_weight, v_weighted_done FROM scored;

        IF v_total_weight > 0 THEN
            v_percent := ROUND((v_weighted_done / v_total_weight) * 100.0)::INT;
            RETURN LEAST(100, GREATEST(0, v_percent))::SMALLINT;
        END IF;
    END IF;

    SELECT count(*)::INT, count(*) FILTER (WHERE wt.status IN ('completed', 'client_approved'))::INT
    INTO v_task_total, v_task_done
    FROM public.work_tasks AS wt WHERE wt.work_id = p_work_id AND wt.is_client_visible = true;

    IF v_task_total = 0 THEN RETURN 0::SMALLINT; END IF;

    v_percent := ROUND((v_task_done::NUMERIC / v_task_total::NUMERIC) * 100.0)::INT;
    RETURN LEAST(100, GREATEST(0, v_percent))::SMALLINT;
END;
$$;

REVOKE ALL ON FUNCTION public.compute_client_work_progress(UUID, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.compute_client_work_progress(UUID, JSONB) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_client_work_progress_from_milestones()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    NEW.client_progress_percent := public.compute_client_work_progress(NEW.id, NEW.milestones);
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_progress_on_client_works ON public.client_works;
CREATE TRIGGER trg_sync_progress_on_client_works
    BEFORE INSERT OR UPDATE OF milestones ON public.client_works
    FOR EACH ROW EXECUTE FUNCTION public.sync_client_work_progress_from_milestones();

CREATE OR REPLACE FUNCTION public.sync_client_work_progress()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_new_progress SMALLINT;
BEGIN
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        SELECT public.compute_client_work_progress(cw.id, cw.milestones) INTO v_new_progress
        FROM public.client_works AS cw WHERE cw.id = NEW.work_id;
        IF v_new_progress IS NOT NULL THEN
            UPDATE public.client_works SET client_progress_percent = v_new_progress
            WHERE id = NEW.work_id AND client_progress_percent IS DISTINCT FROM v_new_progress;
        END IF;
    END IF;

    IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.work_id IS DISTINCT FROM NEW.work_id) THEN
        IF EXISTS (SELECT 1 FROM public.client_works WHERE id = OLD.work_id) THEN
            SELECT public.compute_client_work_progress(cw.id, cw.milestones) INTO v_new_progress
            FROM public.client_works AS cw WHERE cw.id = OLD.work_id;
            IF v_new_progress IS NOT NULL THEN
                UPDATE public.client_works SET client_progress_percent = v_new_progress
                WHERE id = OLD.work_id AND client_progress_percent IS DISTINCT FROM v_new_progress;
            END IF;
        END IF;
    END IF;

    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_client_work_progress ON public.work_tasks;
CREATE TRIGGER trg_sync_client_work_progress
    AFTER INSERT OR UPDATE OF status, is_client_visible, milestone_id, work_id OR DELETE ON public.work_tasks
    FOR EACH ROW EXECUTE FUNCTION public.sync_client_work_progress();

COMMIT;
```


### 6.3 Migration 3 (`20261202000003_client_hub_channels_messages_threads.sql`)
Covers: `hub_channels`, `#financials` privilege guard, `hub_channel_members`, `hub_messages` (single-level threading, TOCTOU `FOR SHARE`, zero-width stripping, immutable `hub_message_revisions`, `15m` edit lock), `hub_message_reactions` (`LATERAL jsonb_agg` feed RPC `get_hub_channel_feed`), `hub_voice_notes`, and `hub_drive_links`.

```sql
BEGIN;

CREATE OR REPLACE FUNCTION public.are_valid_waveform_peaks(p_peaks SMALLINT[])
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
STRICT
SET search_path = pg_catalog
AS $$
    SELECT cardinality(p_peaks) = 64
       AND NOT EXISTS (
           SELECT 1 FROM unnest(p_peaks) AS v WHERE v IS NULL OR v < 0 OR v > 100
       );
$$;

CREATE TABLE IF NOT EXISTS public.hub_channels (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    slug TEXT NOT NULL CHECK (slug ~ '^[a-z0-9][a-z0-9:-]{1,98}[a-z0-9]$'),
    name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
    description TEXT CHECK (description IS NULL OR length(btrim(description)) <= 300),
    channel_type TEXT NOT NULL CHECK (
        channel_type IN ('public_project', 'team_internal', 'super_admin_client_only', 'direct_monitored')
    ),
    discipline_tag TEXT CHECK (
        discipline_tag IS NULL OR discipline_tag IN ('general', 'design', 'development', 'qa', 'strategy', 'ops')
    ),
    dm_participant_a UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    dm_participant_b UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    is_archived BOOLEAN NOT NULL DEFAULT false,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    last_message_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT uq_hub_channels_id_work UNIQUE (id, work_id),
    CONSTRAINT uq_hub_channels_work_slug UNIQUE (work_id, slug),
    CONSTRAINT chk_hub_channels_dm_participants CHECK (
        (
            channel_type = 'direct_monitored'
            AND dm_participant_a IS NOT NULL
            AND dm_participant_b IS NOT NULL
            AND dm_participant_a < dm_participant_b
        )
        OR (
            channel_type <> 'direct_monitored'
            AND dm_participant_a IS NULL
            AND dm_participant_b IS NULL
        )
    )
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_hub_channels_dm_pair
    ON public.hub_channels (work_id, dm_participant_a, dm_participant_b)
    WHERE channel_type = 'direct_monitored';

CREATE INDEX IF NOT EXISTS idx_hub_channels_work_type_active
    ON public.hub_channels (work_id, channel_type, is_archived, last_message_at DESC NULLS LAST);

DROP TRIGGER IF EXISTS trg_hub_channels_updated_at ON public.hub_channels;
CREATE TRIGGER trg_hub_channels_updated_at BEFORE UPDATE ON public.hub_channels FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.guard_financials_channel_privilege()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
BEGIN
    IF lower(NEW.slug) IN ('financials', 'executive-retainer')
       AND NEW.channel_type <> 'super_admin_client_only' THEN
        RAISE EXCEPTION 'Reserved financial channel slug must use super_admin_client_only channel_type.' USING ERRCODE = '23514';
    END IF;

    IF NEW.channel_type = 'super_admin_client_only'
       OR (TG_OP = 'UPDATE' AND OLD.channel_type = 'super_admin_client_only')
       OR (TG_OP = 'UPDATE' AND NEW.channel_type IS DISTINCT FROM OLD.channel_type) THEN
        IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT public.is_super_admin() THEN
            RAISE EXCEPTION 'Forbidden: Only Super Admin can create or reclassify super_admin_client_only (#financials) channels.'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_financials_channel_privilege ON public.hub_channels;
CREATE TRIGGER trg_guard_financials_channel_privilege BEFORE INSERT OR UPDATE ON public.hub_channels FOR EACH ROW EXECUTE FUNCTION public.guard_financials_channel_privilege();

CREATE TABLE IF NOT EXISTS public.hub_channel_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id UUID NOT NULL,
    work_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    access_mode TEXT NOT NULL DEFAULT 'allow' CHECK (access_mode IN ('allow', 'deny')),
    last_read_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    muted BOOLEAN NOT NULL DEFAULT false,
    granted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_channel_members_channel_work FOREIGN KEY (channel_id, work_id) REFERENCES public.hub_channels(id, work_id) ON DELETE CASCADE,
    CONSTRAINT uq_hub_channel_members_channel_user UNIQUE (channel_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_hub_channel_members_user_work ON public.hub_channel_members (user_id, work_id);
DROP TRIGGER IF EXISTS trg_hub_channel_members_updated_at ON public.hub_channel_members;
CREATE TRIGGER trg_hub_channel_members_updated_at BEFORE UPDATE ON public.hub_channel_members FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

CREATE OR REPLACE FUNCTION public.guard_channel_member_privilege()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_channel_type TEXT;
    v_member_role TEXT;
BEGIN
    SELECT channel_type INTO v_channel_type FROM public.hub_channels WHERE id = NEW.channel_id;
    SELECT wm.member_role INTO v_member_role FROM public.work_members AS wm WHERE wm.work_id = NEW.work_id AND wm.user_id = NEW.user_id;

    IF v_channel_type = 'super_admin_client_only' AND NEW.access_mode = 'allow' THEN
        IF v_member_role IS NULL OR v_member_role NOT IN ('client_primary', 'client_stakeholder') THEN
            RAISE EXCEPTION 'Managers, employees, and freelancers cannot be granted access to super_admin_client_only channels.' USING ERRCODE = '42501';
        END IF;
        IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT public.is_super_admin() THEN
            RAISE EXCEPTION 'Only Super Admin may enroll stakeholders into #financials channels.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF v_channel_type = 'team_internal' AND NEW.access_mode = 'allow' THEN
        IF v_member_role IN ('client_primary', 'client_stakeholder') THEN
            RAISE EXCEPTION 'Clients cannot be enrolled into team_internal channels.' USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_channel_member_privilege ON public.hub_channel_members;
CREATE TRIGGER trg_guard_channel_member_privilege BEFORE INSERT OR UPDATE OF access_mode, channel_id, user_id ON public.hub_channel_members FOR EACH ROW EXECUTE FUNCTION public.guard_channel_member_privilege();

CREATE TABLE IF NOT EXISTS public.hub_messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    channel_id UUID NOT NULL,
    work_id UUID NOT NULL,
    sender_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    sender_display_snapshot TEXT NOT NULL CHECK (length(btrim(sender_display_snapshot)) BETWEEN 1 AND 100),
    sender_role_snapshot TEXT NOT NULL CHECK (
        sender_role_snapshot IN ('admin', 'manager', 'employee', 'freelancer', 'client_primary', 'client_stakeholder', 'system')
    ),
    message_kind TEXT NOT NULL DEFAULT 'text' CHECK (
        message_kind IN ('text', 'voice_note', 'drive_share', 'system_event', 'milestone_card')
    ),
    body TEXT NOT NULL DEFAULT '' CHECK (octet_length(body) <= 16000),
    parent_message_id UUID REFERENCES public.hub_messages(id) ON DELETE CASCADE,
    quoted_message_id UUID REFERENCES public.hub_messages(id) ON DELETE SET NULL,
    client_nonce UUID NOT NULL,
    reply_count INT NOT NULL DEFAULT 0 CHECK (reply_count >= 0),
    last_reply_at TIMESTAMPTZ,
    reply_participant_ids UUID[] NOT NULL DEFAULT '{}'::UUID[],
    is_pinned BOOLEAN NOT NULL DEFAULT false,
    dlp_flagged BOOLEAN NOT NULL DEFAULT false,
    edited_at TIMESTAMPTZ,
    deleted_at TIMESTAMPTZ,
    deleted_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_messages_channel_work FOREIGN KEY (channel_id, work_id) REFERENCES public.hub_channels(id, work_id) ON DELETE CASCADE,
    CONSTRAINT uq_hub_messages_id_channel_work UNIQUE (id, channel_id, work_id),
    CONSTRAINT uq_hub_messages_idempotency UNIQUE (channel_id, sender_id, client_nonce),
    CONSTRAINT chk_hub_messages_no_self_parent CHECK (parent_message_id IS DISTINCT FROM id),
    CONSTRAINT chk_hub_messages_no_self_quote CHECK (quoted_message_id IS DISTINCT FROM id),
    CONSTRAINT chk_hub_messages_deleted_consistency CHECK ((deleted_at IS NULL AND deleted_by IS NULL) OR deleted_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_hub_messages_channel_feed_cursor ON public.hub_messages (channel_id, created_at DESC, id DESC) WHERE parent_message_id IS NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_hub_messages_thread_replies ON public.hub_messages (parent_message_id, created_at ASC, id ASC) WHERE parent_message_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_hub_messages_pinned ON public.hub_messages (channel_id, created_at DESC) WHERE is_pinned = true AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_hub_messages_unread_scan ON public.hub_messages (channel_id, created_at DESC) WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_hub_messages_updated_at ON public.hub_messages;
CREATE TRIGGER trg_hub_messages_updated_at BEFORE UPDATE ON public.hub_messages FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

REVOKE DELETE ON public.hub_messages FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.hub_message_revisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID NOT NULL,
    channel_id UUID NOT NULL,
    work_id UUID NOT NULL,
    revision_number INT NOT NULL CHECK (revision_number >= 1),
    previous_body TEXT NOT NULL,
    edited_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    revision_reason TEXT NOT NULL DEFAULT 'user_edit' CHECK (
        revision_reason IN ('user_edit', 'soft_delete', 'dlp_redaction', 'moderator_action')
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_message_revisions_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE CASCADE,
    CONSTRAINT uq_hub_message_revisions_num UNIQUE (message_id, revision_number)
);

CREATE INDEX IF NOT EXISTS idx_hub_message_revisions_msg_rev ON public.hub_message_revisions (message_id, revision_number DESC);
REVOKE UPDATE, DELETE ON public.hub_message_revisions FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.hub_messages_before_insert_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_parent_channel UUID;
    v_parent_work UUID;
    v_parent_parent UUID;
    v_parent_deleted TIMESTAMPTZ;
    v_quote_channel UUID;
    v_quote_work UUID;
BEGIN
    PERFORM 1 FROM public.client_works WHERE id = NEW.work_id FOR SHARE;
    IF v_uid IS NOT NULL THEN
        PERFORM 1 FROM public.work_members WHERE work_id = NEW.work_id AND user_id = v_uid FOR SHARE;
    END IF;

    IF current_setting('role', true) IN ('authenticated', 'anon') THEN
        IF v_uid IS NULL OR NEW.sender_id IS DISTINCT FROM v_uid THEN
            RAISE EXCEPTION 'Forbidden: sender_id must match authenticated user.' USING ERRCODE = '42501';
        END IF;
        IF NOT public.can_write_hub_channel(NEW.channel_id) THEN
            RAISE EXCEPTION 'Forbidden: channel write access denied or project Hub disabled.' USING ERRCODE = '42501';
        END IF;
    END IF;

    IF NEW.parent_message_id IS NOT NULL THEN
        SELECT m.channel_id, m.work_id, m.parent_message_id, m.deleted_at
        INTO v_parent_channel, v_parent_work, v_parent_parent, v_parent_deleted
        FROM public.hub_messages AS m WHERE m.id = NEW.parent_message_id;

        IF NOT FOUND OR v_parent_channel IS DISTINCT FROM NEW.channel_id OR v_parent_work IS DISTINCT FROM NEW.work_id THEN
            RAISE EXCEPTION 'Thread parent must exist in the same channel and project.' USING ERRCODE = '23514';
        END IF;
        IF v_parent_deleted IS NOT NULL THEN
            RAISE EXCEPTION 'Cannot reply to a deleted message.' USING ERRCODE = '23514';
        END IF;
        IF v_parent_parent IS NOT NULL THEN
            RAISE EXCEPTION 'Single-level threading invariant violation: nested replies under thread replies are forbidden.' USING ERRCODE = '23514';
        END IF;
    END IF;

    IF NEW.quoted_message_id IS NOT NULL THEN
        SELECT m.channel_id, m.work_id INTO v_quote_channel, v_quote_work FROM public.hub_messages AS m WHERE m.id = NEW.quoted_message_id;
        IF NOT FOUND OR v_quote_channel IS DISTINCT FROM NEW.channel_id OR v_quote_work IS DISTINCT FROM NEW.work_id THEN
            RAISE EXCEPTION 'Quoted message must belong to the same channel and project.' USING ERRCODE = '23514';
        END IF;
    END IF;

    -- Layer 3 DB hygiene: strip invisible zero-width & bidi obfuscation characters
    NEW.body := regexp_replace(COALESCE(NEW.body, ''), E'[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]', '', 'g');
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_hub_messages_before_insert ON public.hub_messages;
CREATE TRIGGER trg_hub_messages_before_insert BEFORE INSERT ON public.hub_messages FOR EACH ROW EXECUTE FUNCTION public.hub_messages_before_insert_guard();

CREATE OR REPLACE FUNCTION public.hub_messages_before_update_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_super_admin BOOLEAN := public.is_super_admin();
    v_is_project_manager BOOLEAN := false;
    v_next_rev INT;
    v_reason TEXT;
BEGIN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.channel_id IS DISTINCT FROM OLD.channel_id
       OR NEW.work_id IS DISTINCT FROM OLD.work_id OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
       OR NEW.client_nonce IS DISTINCT FROM OLD.client_nonce OR NEW.parent_message_id IS DISTINCT FROM OLD.parent_message_id
       OR NEW.quoted_message_id IS DISTINCT FROM OLD.quoted_message_id OR NEW.message_kind IS DISTINCT FROM OLD.message_kind
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
        RAISE EXCEPTION 'Immutable message attributes cannot be modified.' USING ERRCODE = '42501';
    END IF;

    IF current_setting('role', true) IN ('authenticated', 'anon') THEN
        SELECT EXISTS (
            SELECT 1 FROM public.work_members wm
            WHERE wm.work_id = OLD.work_id AND wm.user_id = v_uid AND wm.member_role = 'manager'
              AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())
        ) INTO v_is_project_manager;

        IF NEW.is_pinned IS DISTINCT FROM OLD.is_pinned THEN
            IF NOT (v_is_super_admin OR (v_is_project_manager AND public.can_read_hub_channel(OLD.channel_id))) THEN
                RAISE EXCEPTION 'Only Super Admin or Project Manager may pin messages.' USING ERRCODE = '42501';
            END IF;
        END IF;

        IF NEW.body IS DISTINCT FROM OLD.body THEN
            IF OLD.dlp_flagged AND NOT v_is_super_admin AND NOT v_is_project_manager THEN
                RAISE EXCEPTION 'DLP-flagged messages are forensically locked and cannot be edited.' USING ERRCODE = '42501';
            END IF;
            IF OLD.sender_id IS DISTINCT FROM v_uid AND NOT v_is_super_admin AND NOT v_is_project_manager THEN
                RAISE EXCEPTION 'Only the author or moderation leadership may edit message content.' USING ERRCODE = '42501';
            END IF;
            IF OLD.sender_id = v_uid AND NOT v_is_super_admin AND NOT v_is_project_manager THEN
                IF OLD.deleted_at IS NOT NULL OR now() > OLD.created_at + INTERVAL '15 minutes' THEN
                    RAISE EXCEPTION 'Message edit window (15 minutes) has expired.' USING ERRCODE = '42501';
                END IF;
            END IF;
            NEW.body := regexp_replace(COALESCE(NEW.body, ''), E'[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]', '', 'g');
            NEW.edited_at := timezone('utc'::text, now());
        END IF;

        IF NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
            IF OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL AND NOT v_is_super_admin THEN
                RAISE EXCEPTION 'Soft-deleted messages cannot be restored by non-admin users.' USING ERRCODE = '42501';
            END IF;
            IF OLD.dlp_flagged AND NOT v_is_super_admin THEN
                RAISE EXCEPTION 'DLP-flagged messages cannot be deleted.' USING ERRCODE = '42501';
            END IF;
            IF OLD.sender_id IS DISTINCT FROM v_uid AND NOT v_is_super_admin AND NOT v_is_project_manager THEN
                RAISE EXCEPTION 'Forbidden soft-delete.' USING ERRCODE = '42501';
            END IF;
            IF OLD.sender_id = v_uid AND NOT v_is_super_admin AND NOT v_is_project_manager THEN
                IF now() > OLD.created_at + INTERVAL '15 minutes' THEN
                    RAISE EXCEPTION 'Author soft-delete window (15 minutes) has expired.' USING ERRCODE = '42501';
                END IF;
            END IF;
            IF NEW.deleted_at IS NOT NULL THEN NEW.deleted_by := COALESCE(v_uid, NEW.deleted_by); END IF;
        END IF;
    END IF;

    IF (NEW.body IS DISTINCT FROM OLD.body) OR (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) THEN
        v_reason := CASE
            WHEN NEW.dlp_flagged AND NOT OLD.dlp_flagged THEN 'dlp_redaction'
            WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
                CASE WHEN v_uid IS DISTINCT FROM OLD.sender_id THEN 'moderator_action' ELSE 'soft_delete' END
            ELSE 'user_edit'
        END;
        SELECT COALESCE(max(revision_number), 0) + 1 INTO v_next_rev FROM public.hub_message_revisions WHERE message_id = OLD.id;
        INSERT INTO public.hub_message_revisions (message_id, channel_id, work_id, revision_number, previous_body, edited_by, revision_reason)
        VALUES (OLD.id, OLD.channel_id, OLD.work_id, v_next_rev, OLD.body, COALESCE(v_uid, NEW.deleted_by), v_reason);
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_hub_messages_before_update ON public.hub_messages;
CREATE TRIGGER trg_hub_messages_before_update BEFORE UPDATE ON public.hub_messages FOR EACH ROW EXECUTE FUNCTION public.hub_messages_before_update_guard();

CREATE OR REPLACE FUNCTION public.hub_messages_sync_thread_stats()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_reply_count INT;
    v_last_reply TIMESTAMPTZ;
    v_participants UUID[];
BEGIN
    IF TG_OP = 'INSERT' AND NEW.deleted_at IS NULL THEN
        UPDATE public.hub_channels SET last_message_at = GREATEST(COALESCE(last_message_at, NEW.created_at), NEW.created_at) WHERE id = NEW.channel_id;
    END IF;

    IF NEW.parent_message_id IS NOT NULL THEN
        PERFORM 1 FROM public.hub_messages WHERE id = NEW.parent_message_id FOR UPDATE;
        SELECT count(*) FILTER (WHERE r.deleted_at IS NULL)::INT, max(r.created_at) FILTER (WHERE r.deleted_at IS NULL)
        INTO v_reply_count, v_last_reply FROM public.hub_messages AS r WHERE r.parent_message_id = NEW.parent_message_id;

        SELECT COALESCE(array_agg(p.sender_id ORDER BY p.latest_at DESC), '{}'::UUID[]) INTO v_participants
        FROM (
            SELECT r.sender_id, max(r.created_at) AS latest_at
            FROM public.hub_messages AS r
            WHERE r.parent_message_id = NEW.parent_message_id AND r.deleted_at IS NULL AND r.sender_id IS NOT NULL
            GROUP BY r.sender_id ORDER BY max(r.created_at) DESC LIMIT 5
        ) AS p;

        UPDATE public.hub_messages SET reply_count = v_reply_count, last_reply_at = v_last_reply, reply_participant_ids = v_participants WHERE id = NEW.parent_message_id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_hub_messages_sync_thread_stats ON public.hub_messages;
CREATE TRIGGER trg_hub_messages_sync_thread_stats AFTER INSERT OR UPDATE OF deleted_at ON public.hub_messages FOR EACH ROW EXECUTE FUNCTION public.hub_messages_sync_thread_stats();

CREATE TABLE IF NOT EXISTS public.hub_message_reactions (
    message_id UUID NOT NULL,
    channel_id UUID NOT NULL,
    work_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL CHECK (emoji IN ('👍', '✅', '❤️', '🔥', '👀', '🙌')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    PRIMARY KEY (message_id, user_id, emoji),
    CONSTRAINT fk_hub_message_reactions_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_hub_message_reactions_agg ON public.hub_message_reactions (message_id, emoji, created_at);

CREATE TABLE IF NOT EXISTS public.hub_voice_notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID NOT NULL UNIQUE,
    channel_id UUID NOT NULL,
    work_id UUID NOT NULL,
    uploader_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    storage_bucket TEXT NOT NULL DEFAULT 'hub-media' CHECK (storage_bucket = 'hub-media'),
    storage_path TEXT NOT NULL UNIQUE CHECK (
        storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$'
    ),
    mime_type TEXT NOT NULL CHECK (mime_type IN ('audio/mp4', 'audio/mp4;codecs=mp4a.40.2', 'audio/webm', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus')),
    byte_size INT NOT NULL CHECK (byte_size > 0 AND byte_size <= 2621440),
    duration_ms INT NOT NULL CHECK (duration_ms > 0 AND duration_ms <= 125000),
    waveform_peaks SMALLINT[] NOT NULL CHECK (public.are_valid_waveform_peaks(waveform_peaks)),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT fk_hub_voice_notes_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_hub_voice_notes_channel_created ON public.hub_voice_notes (channel_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_voice_notes_work ON public.hub_voice_notes (work_id);

CREATE TABLE IF NOT EXISTS public.hub_drive_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    message_id UUID,
    channel_id UUID,
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    task_id UUID,
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    drive_file_id TEXT NOT NULL CHECK (drive_file_id ~ '^[A-Za-z0-9_-]{10,128}$'),
    resource_type TEXT NOT NULL CHECK (resource_type IN ('file', 'document', 'spreadsheet', 'presentation', 'folder')),
    raw_url TEXT NOT NULL CHECK (raw_url ~* '^https://(drive|docs)\.google\.com/'),
    canonical_url TEXT NOT NULL CHECK (canonical_url ~* '^https://(drive|docs)\.google\.com/'),
    preview_embed_url TEXT NOT NULL CHECK (preview_embed_url ~* '^https://(drive|docs)\.google\.com/'),
    resource_key TEXT CHECK (resource_key IS NULL OR resource_key ~ '^[A-Za-z0-9_-]{1,128}$'),
    title TEXT NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 240),
    is_restricted_hint BOOLEAN NOT NULL DEFAULT false,
    is_pinned_asset BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT fk_hub_drive_links_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE CASCADE,
    CONSTRAINT fk_hub_drive_links_task FOREIGN KEY (task_id, work_id) REFERENCES public.work_tasks(id, work_id) ON DELETE SET NULL,
    CONSTRAINT chk_hub_drive_links_msg_pair CHECK ((message_id IS NULL AND channel_id IS NULL) OR (message_id IS NOT NULL AND channel_id IS NOT NULL))
);

CREATE INDEX IF NOT EXISTS idx_hub_drive_links_work_pinned ON public.hub_drive_links (work_id, is_pinned_asset, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_drive_links_channel ON public.hub_drive_links (channel_id, created_at DESC) WHERE channel_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hub_drive_links_task ON public.hub_drive_links (task_id) WHERE task_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.get_hub_channel_feed(
    p_channel_id UUID,
    p_before_created_at TIMESTAMPTZ DEFAULT NULL,
    p_before_id UUID DEFAULT NULL,
    p_limit INT DEFAULT 50
)
RETURNS TABLE (
    id UUID, channel_id UUID, work_id UUID, sender_id UUID,
    sender_display_snapshot TEXT, sender_role_snapshot TEXT, message_kind TEXT, body TEXT,
    quoted_message_id UUID, client_nonce UUID, reply_count INT, last_reply_at TIMESTAMPTZ,
    reply_participant_ids UUID[], is_pinned BOOLEAN, dlp_flagged BOOLEAN, edited_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ, reactions JSONB, voice_note JSONB, drive_links JSONB
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
    SELECT
        m.id, m.channel_id, m.work_id, m.sender_id,
        m.sender_display_snapshot, m.sender_role_snapshot, m.message_kind, m.body,
        m.quoted_message_id, m.client_nonce, m.reply_count, m.last_reply_at,
        m.reply_participant_ids, m.is_pinned, m.dlp_flagged, m.edited_at, m.created_at,
        COALESCE(rx.reactions, '[]'::jsonb) AS reactions,
        vn.voice_note,
        COALESCE(dl.drive_links, '[]'::jsonb) AS drive_links
    FROM public.hub_messages AS m
    LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('emoji', r_agg.emoji, 'count', r_agg.cnt, 'reacted_by_me', r_agg.reacted_by_me, 'user_ids', r_agg.user_ids) ORDER BY r_agg.first_at ASC) AS reactions
        FROM (
            SELECT r.emoji, count(*)::INT AS cnt, bool_or(r.user_id = (SELECT auth.uid())) AS reacted_by_me, array_agg(r.user_id ORDER BY r.created_at ASC) AS user_ids, min(r.created_at) AS first_at
            FROM public.hub_message_reactions AS r WHERE r.message_id = m.id GROUP BY r.emoji
        ) AS r_agg
    ) AS rx ON true
    LEFT JOIN LATERAL (
        SELECT jsonb_build_object('id', v.id, 'storage_path', v.storage_path, 'mime_type', v.mime_type, 'byte_size', v.byte_size, 'duration_ms', v.duration_ms, 'waveform_peaks', v.waveform_peaks) AS voice_note
        FROM public.hub_voice_notes AS v WHERE v.message_id = m.id LIMIT 1
    ) AS vn ON true
    LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('id', d.id, 'drive_file_id', d.drive_file_id, 'resource_type', d.resource_type, 'canonical_url', d.canonical_url, 'preview_embed_url', d.preview_embed_url, 'title', d.title, 'is_restricted_hint', d.is_restricted_hint) ORDER BY d.created_at ASC) AS drive_links
        FROM public.hub_drive_links AS d WHERE d.message_id = m.id
    ) AS dl ON true
    WHERE m.channel_id = p_channel_id AND m.parent_message_id IS NULL AND m.deleted_at IS NULL
      AND (p_before_created_at IS NULL OR (m.created_at, m.id) < (p_before_created_at, COALESCE(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
$$;

REVOKE ALL ON FUNCTION public.get_hub_channel_feed(UUID, TIMESTAMPTZ, UUID, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_hub_channel_feed(UUID, TIMESTAMPTZ, UUID, INT) TO authenticated;

COMMIT;
```

### 6.4 Migration 4 (`20261202000004_client_hub_dlp_escalations_quota_audit.sql`)
Covers: `hub_audit_logs`, `hub_dlp_whitelist` (approved brand-copy exempt patterns), `hub_dlp_incidents`, `hub_escalations` (`ESC-1001+`, `manager_complaint` / `billing_dispute` pinned `super_admin_only`), `hub_storage_usage` + `reserve_hub_media_slot()` (`650 MiB` alert / `800 MiB` hard cap), `sweep_stale_hub_media_reservations()`, and `hub_keepalive_ping()`.

```sql
BEGIN;

-- 1. Operational & Security Audit Ledger
CREATE TABLE IF NOT EXISTS public.hub_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID REFERENCES public.client_works(id) ON DELETE SET NULL,
    actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    event_type TEXT NOT NULL CHECK (event_type IN (
        'hub_enabled', 'hub_disabled', 'client_seat_provisioned',
        'member_enrolled', 'member_updated', 'member_revoked',
        'channel_created', 'channel_reclassified', 'channel_archived',
        'super_admin_private_read', 'pm_dm_intervened', 'dlp_incident_detected',
        'escalation_created', 'escalation_updated', 'escalation_resolved',
        'deliverable_approved', 'revision_requested',
        'storage_quota_warning_650mb', 'storage_quota_blocked_800mb', 'kill_switch_triggered'
    )),
    target_type TEXT CHECK (target_type IN ('project', 'channel', 'member', 'message', 'escalation', 'storage', 'task')),
    target_id UUID,
    confidential_scope TEXT NOT NULL DEFAULT 'standard' CHECK (confidential_scope IN ('standard', 'super_admin_only')),
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_hub_audit_logs_work_created ON public.hub_audit_logs (work_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_audit_logs_event_created ON public.hub_audit_logs (event_type, created_at DESC);
REVOKE UPDATE, DELETE ON public.hub_audit_logs FROM PUBLIC, anon, authenticated;

-- 2. Brand-Copy DLP Whitelist (Exempts curated emails/handles e.g. support@clientbrand.com)
CREATE TABLE IF NOT EXISTS public.hub_dlp_whitelist (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    pattern_type TEXT NOT NULL CHECK (pattern_type IN ('email_address', 'phone_number', 'domain')),
    pattern_value TEXT NOT NULL CHECK (length(btrim(pattern_value)) BETWEEN 3 AND 160),
    reason TEXT NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 300),
    created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT uq_hub_dlp_whitelist_work_val UNIQUE (work_id, pattern_value)
);

CREATE INDEX IF NOT EXISTS idx_hub_dlp_whitelist_work ON public.hub_dlp_whitelist (work_id);

-- 3. DLP Forensic Incidents
CREATE TABLE IF NOT EXISTS public.hub_dlp_incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    channel_id UUID NOT NULL,
    message_id UUID,
    offender_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    detection_layer TEXT NOT NULL CHECK (detection_layer IN ('server_action', 'postgres_trigger', 'filename_upload')),
    incident_type TEXT NOT NULL CHECK (
        incident_type IN ('phone_number', 'email_address', 'whatsapp_link', 'telegram_link', 'external_booking_link', 'obfuscated_contact')
    ),
    action_taken TEXT NOT NULL CHECK (action_taken IN ('redacted', 'flagged_only', 'blocked')),
    raw_excerpt TEXT NOT NULL CHECK (octet_length(raw_excerpt) <= 4000),
    matched_pattern TEXT CHECK (matched_pattern IS NULL OR length(matched_pattern) <= 120),
    reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    review_notes TEXT CHECK (review_notes IS NULL OR length(review_notes) <= 1000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_dlp_incidents_channel_work FOREIGN KEY (channel_id, work_id) REFERENCES public.hub_channels(id, work_id) ON DELETE CASCADE,
    CONSTRAINT fk_hub_dlp_incidents_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_hub_dlp_incidents_work_created ON public.hub_dlp_incidents (work_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hub_dlp_incidents_unreviewed ON public.hub_dlp_incidents (work_id, created_at DESC) WHERE reviewed_at IS NULL;
REVOKE DELETE ON public.hub_dlp_incidents FROM PUBLIC, anon, authenticated;

-- 4. Escalation SLA Desk (ESC-1001+)
CREATE SEQUENCE IF NOT EXISTS public.escalation_code_seq AS BIGINT START WITH 1001 INCREMENT BY 1 NO CYCLE;

CREATE TABLE IF NOT EXISTS public.hub_escalations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    escalation_code TEXT NOT NULL UNIQUE DEFAULT ('ESC-' || nextval('public.escalation_code_seq')::text),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    channel_id UUID,
    message_id UUID,
    raised_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    category TEXT NOT NULL CHECK (category IN ('delivery_delay', 'quality_concern', 'access_issue', 'billing_dispute', 'manager_complaint', 'other')),
    severity TEXT NOT NULL DEFAULT 'high' CHECK (severity IN ('low', 'medium', 'high', 'critical')),
    target_scope TEXT NOT NULL DEFAULT 'manager_and_admin' CHECK (target_scope IN ('manager_and_admin', 'super_admin_only')),
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (
        status IN ('submitted', 'acknowledged', 'in_remediation', 'pending_verification', 'reopened', 'super_admin_locked', 'resolved')
    ),
    subject TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 3 AND 200),
    description TEXT NOT NULL CHECK (length(btrim(description)) BETWEEN 10 AND 8000),
    assigned_to UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    sla_due_at TIMESTAMPTZ NOT NULL DEFAULT (timezone('utc'::text, now()) + INTERVAL '4 hours'),
    acknowledged_at TIMESTAMPTZ,
    resolved_at TIMESTAMPTZ,
    resolved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolution_summary TEXT CHECK (resolution_summary IS NULL OR length(btrim(resolution_summary)) <= 4000),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),

    CONSTRAINT fk_hub_escalations_channel_work FOREIGN KEY (channel_id, work_id) REFERENCES public.hub_channels(id, work_id) ON DELETE SET NULL,
    CONSTRAINT fk_hub_escalations_msg FOREIGN KEY (message_id, channel_id, work_id) REFERENCES public.hub_messages(id, channel_id, work_id) ON DELETE SET NULL,
    CONSTRAINT chk_hub_escalations_msg_requires_channel CHECK (message_id IS NULL OR channel_id IS NOT NULL),
    CONSTRAINT chk_hub_escalations_confidential_scope CHECK (category NOT IN ('manager_complaint', 'billing_dispute') OR target_scope = 'super_admin_only')
);

CREATE INDEX IF NOT EXISTS idx_hub_escalations_work_scope_sla ON public.hub_escalations (work_id, target_scope, status, sla_due_at ASC);
CREATE INDEX IF NOT EXISTS idx_hub_escalations_raised_by ON public.hub_escalations (raised_by, created_at DESC) WHERE raised_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hub_escalations_open_sla ON public.hub_escalations (sla_due_at ASC) WHERE status <> 'resolved';

DROP TRIGGER IF EXISTS trg_hub_escalations_updated_at ON public.hub_escalations;
CREATE TRIGGER trg_hub_escalations_updated_at BEFORE UPDATE ON public.hub_escalations FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
REVOKE DELETE ON public.hub_escalations FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_escalation_governance()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_is_super_admin BOOLEAN := public.is_super_admin();
BEGIN
    IF NEW.category IN ('manager_complaint', 'billing_dispute') THEN
        NEW.target_scope := 'super_admin_only';
        IF TG_OP = 'INSERT' THEN
            NEW.status := 'super_admin_locked';
            NEW.assigned_to := NULL;
        END IF;
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF current_setting('role', true) IN ('authenticated', 'anon') THEN NEW.raised_by := v_uid; END IF;
    ELSE
        IF OLD.target_scope = 'super_admin_only' AND NEW.target_scope IS DISTINCT FROM 'super_admin_only' THEN
            RAISE EXCEPTION 'Confidential super_admin_only escalation scope cannot be downgraded.' USING ERRCODE = '42501';
        END IF;
        IF NEW.status = 'acknowledged' AND NEW.acknowledged_at IS NULL THEN
            NEW.acknowledged_at := timezone('utc'::text, now());
        END IF;
        IF NEW.status = 'resolved' AND NEW.resolved_at IS NULL THEN
            NEW.resolved_at := timezone('utc'::text, now());
            NEW.resolved_by := COALESCE(v_uid, NEW.resolved_by);
        ELSIF NEW.status = 'reopened' THEN
            NEW.resolved_at := NULL;
            NEW.resolved_by := NULL;
        END IF;
        IF current_setting('role', true) IN ('authenticated', 'anon')
           AND NOT v_is_super_admin AND NEW.target_scope = 'super_admin_only'
           AND NEW.raised_by IS DISTINCT FROM v_uid THEN
            RAISE EXCEPTION 'Only Super Admin may modify super_admin_only escalations.' USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_escalation_governance ON public.hub_escalations;
CREATE TRIGGER trg_enforce_escalation_governance BEFORE INSERT OR UPDATE ON public.hub_escalations FOR EACH ROW EXECUTE FUNCTION public.enforce_escalation_governance();

-- 5. Free-Tier Storage Quota Ledger (650 MiB Alert / 800 MiB Hard Cap) & Keepalive RPC
CREATE TABLE IF NOT EXISTS public.hub_storage_usage (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    work_id UUID NOT NULL REFERENCES public.client_works(id) ON DELETE CASCADE,
    channel_id UUID NOT NULL,
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    storage_path TEXT NOT NULL UNIQUE CHECK (
        storage_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$'
    ),
    byte_size BIGINT NOT NULL CHECK (byte_size > 0 AND byte_size <= 2621440),
    status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'committed', 'expired', 'deleted')),
    reserved_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (timezone('utc'::text, now()) + INTERVAL '10 minutes'),
    committed_at TIMESTAMPTZ,
    released_at TIMESTAMPTZ,
    CONSTRAINT fk_hub_storage_usage_channel_work FOREIGN KEY (channel_id, work_id) REFERENCES public.hub_channels(id, work_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_hub_storage_usage_active_bytes ON public.hub_storage_usage (status, byte_size) WHERE status IN ('reserved', 'committed');
CREATE INDEX IF NOT EXISTS idx_hub_storage_usage_stale_reserved ON public.hub_storage_usage (expires_at) WHERE status = 'reserved';
CREATE INDEX IF NOT EXISTS idx_hub_storage_usage_user_reserved ON public.hub_storage_usage (user_id, status) WHERE status = 'reserved';

CREATE OR REPLACE FUNCTION public.sweep_stale_hub_media_reservations()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_expired_count INT := 0;
    v_used_bytes BIGINT := 0;
BEGIN
    UPDATE public.hub_storage_usage
    SET status = 'expired', released_at = timezone('utc'::text, now())
    WHERE status = 'reserved' AND expires_at <= timezone('utc'::text, now());
    GET DIAGNOSTICS v_expired_count = ROW_COUNT;

    SELECT COALESCE(sum(byte_size), 0)::BIGINT INTO v_used_bytes
    FROM public.hub_storage_usage WHERE status IN ('reserved', 'committed');

    RETURN jsonb_build_object(
        'expired_swept', v_expired_count,
        'active_bytes', v_used_bytes,
        'warn_650mb_reached', (v_used_bytes >= 681574400),
        'cap_800mb_reached', (v_used_bytes >= 838860800)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.sweep_stale_hub_media_reservations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sweep_stale_hub_media_reservations() TO service_role;

CREATE OR REPLACE FUNCTION public.reserve_hub_media_slot(
    p_work_id UUID, p_channel_id UUID, p_storage_path TEXT, p_byte_size BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
    v_uid UUID := auth.uid();
    c_warn_bytes CONSTANT BIGINT := 681574400; -- 650 MiB
    c_cap_bytes  CONSTANT BIGINT := 838860800; -- 800 MiB
    c_max_file   CONSTANT BIGINT := 2621440;   -- 2.5 MiB
    v_channel_work_id UUID;
    v_used_bytes BIGINT;
    v_projected_bytes BIGINT;
    v_user_pending_slots INT;
    v_reservation_id UUID;
    v_warning_logged_recently BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501'; END IF;
    IF p_byte_size IS NULL OR p_byte_size <= 0 OR p_byte_size > c_max_file THEN
        RAISE EXCEPTION 'Voice note byte_size must be between 1 and 2621440 bytes (2.5 MB).' USING ERRCODE = '22023';
    END IF;

    SELECT ch.work_id INTO v_channel_work_id FROM public.hub_channels AS ch WHERE ch.id = p_channel_id;
    IF v_channel_work_id IS DISTINCT FROM p_work_id THEN RAISE EXCEPTION 'Storage reservation project/channel mismatch.' USING ERRCODE = '23514'; END IF;
    IF NOT public.can_write_hub_channel(p_channel_id) THEN RAISE EXCEPTION 'Forbidden: channel write access denied.' USING ERRCODE = '42501'; END IF;

    IF p_storage_path IS NULL OR p_storage_path !~ ('^' || p_work_id::text || '/' || p_channel_id::text || '/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$') THEN
        RAISE EXCEPTION 'Invalid storage path namespace for project/channel.' USING ERRCODE = '22023';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended('marca_hub_media_quota_lock', 0));

    UPDATE public.hub_storage_usage SET status = 'expired', released_at = timezone('utc'::text, now())
    WHERE status = 'reserved' AND expires_at <= timezone('utc'::text, now());

    SELECT count(*)::INT INTO v_user_pending_slots FROM public.hub_storage_usage WHERE user_id = v_uid AND status = 'reserved';
    IF v_user_pending_slots >= 5 THEN
        RETURN jsonb_build_object('allowed', false, 'http_status', 429, 'code', 'TOO_MANY_PENDING_UPLOADS', 'cap_bytes', c_cap_bytes);
    END IF;

    SELECT COALESCE(sum(byte_size), 0)::BIGINT INTO v_used_bytes FROM public.hub_storage_usage WHERE status IN ('reserved', 'committed');
    v_projected_bytes := v_used_bytes + p_byte_size;

    IF v_projected_bytes > c_cap_bytes THEN
        INSERT INTO public.hub_audit_logs (work_id, actor_id, event_type, target_type, confidential_scope, metadata)
        VALUES (p_work_id, v_uid, 'storage_quota_blocked_800mb', 'storage', 'super_admin_only', jsonb_build_object('used_bytes', v_used_bytes, 'requested_bytes', p_byte_size, 'hard_cap_bytes', c_cap_bytes));
        RETURN jsonb_build_object('allowed', false, 'http_status', 413, 'code', 'HUB_MEDIA_QUOTA_EXCEEDED', 'used_bytes', v_used_bytes, 'requested_bytes', p_byte_size, 'warn_threshold_bytes', c_warn_bytes, 'cap_bytes', c_cap_bytes);
    END IF;

    INSERT INTO public.hub_storage_usage (work_id, channel_id, user_id, storage_path, byte_size, status)
    VALUES (p_work_id, p_channel_id, v_uid, p_storage_path, p_byte_size, 'reserved') RETURNING id INTO v_reservation_id;

    IF v_projected_bytes >= c_warn_bytes THEN
        SELECT EXISTS (
            SELECT 1 FROM public.hub_audit_logs WHERE event_type = 'storage_quota_warning_650mb' AND created_at >= timezone('utc'::text, now()) - INTERVAL '6 hours'
        ) INTO v_warning_logged_recently;
        IF NOT v_warning_logged_recently THEN
            INSERT INTO public.hub_audit_logs (work_id, actor_id, event_type, target_type, confidential_scope, metadata)
            VALUES (p_work_id, v_uid, 'storage_quota_warning_650mb', 'storage', 'super_admin_only', jsonb_build_object('projected_bytes', v_projected_bytes, 'warn_threshold_bytes', c_warn_bytes, 'cap_bytes', c_cap_bytes));
        END IF;
    END IF;

    RETURN jsonb_build_object('allowed', true, 'http_status', 200, 'reservation_id', v_reservation_id, 'storage_path', p_storage_path, 'used_bytes_after', v_projected_bytes, 'warn_threshold_reached', (v_projected_bytes >= c_warn_bytes), 'warn_threshold_bytes', c_warn_bytes, 'cap_bytes', c_cap_bytes);
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_hub_media_slot(UUID, UUID, TEXT, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reserve_hub_media_slot(UUID, UUID, TEXT, BIGINT) TO authenticated;

CREATE OR REPLACE FUNCTION public.commit_hub_media_slot_on_voice_note()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    UPDATE public.hub_storage_usage SET status = 'committed', committed_at = timezone('utc'::text, now()), byte_size = NEW.byte_size
    WHERE storage_path = NEW.storage_path AND work_id = NEW.work_id AND channel_id = NEW.channel_id AND status IN ('reserved', 'committed');
    IF NOT FOUND THEN RAISE EXCEPTION 'Missing valid media quota reservation for storage_path=%', NEW.storage_path USING ERRCODE = '23514'; END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_commit_hub_media_slot ON public.hub_voice_notes;
CREATE TRIGGER trg_commit_hub_media_slot AFTER INSERT ON public.hub_voice_notes FOR EACH ROW EXECUTE FUNCTION public.commit_hub_media_slot_on_voice_note();

CREATE OR REPLACE FUNCTION public.release_hub_media_slot(p_storage_path TEXT)
RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN RAISE EXCEPTION 'Unauthorized' USING ERRCODE = '42501'; END IF;
    UPDATE public.hub_storage_usage SET status = 'deleted', released_at = timezone('utc'::text, now())
    WHERE storage_path = p_storage_path AND status = 'reserved' AND (user_id = v_uid OR public.is_super_admin());
    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.release_hub_media_slot(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.release_hub_media_slot(TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.hub_keepalive_ping()
RETURNS TIMESTAMPTZ LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
    SELECT timezone('utc'::text, now());
$$;

REVOKE ALL ON FUNCTION public.hub_keepalive_ping() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hub_keepalive_ping() TO service_role;

COMMIT;
```

### 6.5 Migration 5 (`20261202000005_client_hub_rls_realtime_storage_rpcs.sql`)
Covers: `can_access_hub_project()`, `can_read_hub_channel()` (`#financials` hard block & `expires_at` instant cutoff), `can_write_hub_channel()`, complete `initPlan`-optimized RLS across all 16 tables, `realtime.messages` Private Broadcast RLS + `broadcast_changes` triggers, `hub-media` Storage bucket + RLS, `hub_participant_directory()` RPC, and `bootstrap_project_hub_channels()` RPC.

```sql
BEGIN;

-- 1. Authoritative Hub Authorization Helpers (STABLE SECURITY DEFINER, initPlan cached)
CREATE OR REPLACE FUNCTION public.can_access_hub_project(p_work_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT public.is_super_admin() OR EXISTS (
        SELECT 1
        FROM public.profiles AS p
        JOIN public.work_members AS wm ON wm.user_id = p.id AND wm.work_id = p_work_id
        JOIN public.client_works AS cw ON cw.id = wm.work_id
        WHERE p.id = (SELECT auth.uid()) AND p.status = 'active' AND cw.archived_at IS NULL AND cw.is_sample = false
          AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())
          AND (
              (p.role = 'client' AND p.account_domain = 'client_hub' AND wm.member_role IN ('client_primary', 'client_stakeholder') AND cw.hub_enabled = true)
              OR (p.role <> 'client' AND p.account_domain = 'internal_crm' AND wm.member_role IN ('manager', 'employee', 'freelancer'))
          )
    );
$$;

REVOKE ALL ON FUNCTION public.can_access_hub_project(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_access_hub_project(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_read_hub_channel(p_channel_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.hub_channels AS ch
        JOIN public.client_works AS cw ON cw.id = ch.work_id
        JOIN public.profiles AS p ON p.id = (SELECT auth.uid())
        LEFT JOIN public.work_members AS wm ON wm.work_id = ch.work_id AND wm.user_id = p.id AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())
        LEFT JOIN public.hub_channel_members AS hcm ON hcm.channel_id = ch.id AND hcm.user_id = p.id
        WHERE ch.id = p_channel_id AND p.status = 'active' AND cw.is_sample = false
          AND (
              (p.role = 'admin' AND p.account_domain = 'internal_crm')
              OR (
                  cw.archived_at IS NULL AND ch.is_archived = false AND wm.id IS NOT NULL AND COALESCE(hcm.access_mode, 'allow') <> 'deny'
                  AND (p.role <> 'client' OR (p.account_domain = 'client_hub' AND wm.member_role IN ('client_primary', 'client_stakeholder') AND cw.hub_enabled = true))
                  AND (
                      CASE
                          WHEN ch.channel_type = 'super_admin_client_only' OR lower(ch.slug) IN ('financials', 'executive-retainer') THEN
                              p.role = 'client' AND p.account_domain = 'client_hub'
                              AND (wm.member_role = 'client_primary' OR (wm.member_role = 'client_stakeholder' AND (wm.can_access_financials = true OR hcm.access_mode = 'allow')))
                          WHEN ch.channel_type = 'team_internal' THEN
                              p.role <> 'client' AND p.account_domain = 'internal_crm'
                              AND (wm.member_role = 'manager' OR (wm.member_role IN ('employee', 'freelancer') AND (hcm.access_mode = 'allow' OR ch.discipline_tag IS NULL OR ch.discipline_tag = 'general' OR ch.discipline_tag = wm.discipline_tag)))
                          WHEN ch.channel_type = 'direct_monitored' THEN
                              wm.member_role = 'manager'
                              OR (p.id IN (ch.dm_participant_a, ch.dm_participant_b) AND (wm.member_role IN ('client_primary', 'client_stakeholder') OR wm.can_direct_message_client = true OR hcm.access_mode = 'allow'))
                          WHEN ch.channel_type = 'public_project' THEN
                              wm.member_role IN ('manager', 'client_primary', 'client_stakeholder')
                              OR (wm.member_role IN ('employee', 'freelancer') AND (hcm.access_mode = 'allow' OR ch.discipline_tag = 'general' OR (ch.discipline_tag IS NOT NULL AND ch.discipline_tag = wm.discipline_tag)))
                          ELSE false
                      END
                  )
              )
          )
    );
$$;

REVOKE ALL ON FUNCTION public.can_read_hub_channel(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_read_hub_channel(UUID) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.can_write_hub_channel(p_channel_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
    SELECT public.can_read_hub_channel(p_channel_id)
       AND EXISTS (
           SELECT 1 FROM public.hub_channels AS ch JOIN public.client_works AS cw ON cw.id = ch.work_id
           WHERE ch.id = p_channel_id AND ch.is_archived = false AND cw.archived_at IS NULL
       );
$$;

REVOKE ALL ON FUNCTION public.can_write_hub_channel(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_write_hub_channel(UUID) TO authenticated, service_role;

-- 2. Enable RLS & Grants Across All 16 Hub Tables
ALTER TABLE public.hub_projects_safe ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_task_internal_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_channel_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_message_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_voice_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_drive_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_dlp_whitelist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_dlp_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_escalations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_storage_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hub_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.work_members, public.work_tasks, public.hub_task_internal_notes,
    public.hub_channels, public.hub_channel_members, public.hub_messages,
    public.hub_message_revisions, public.hub_message_reactions, public.hub_voice_notes,
    public.hub_drive_links, public.hub_dlp_whitelist, public.hub_dlp_incidents,
    public.hub_escalations, public.hub_storage_usage, public.hub_audit_logs
FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.work_members, public.work_tasks,
    public.hub_task_internal_notes, public.hub_channels, public.hub_channel_members,
    public.hub_drive_links, public.hub_dlp_whitelist TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.hub_messages, public.hub_escalations, public.hub_dlp_incidents TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.hub_message_reactions TO authenticated;
GRANT SELECT, INSERT ON public.hub_voice_notes TO authenticated;
GRANT SELECT ON public.hub_message_revisions, public.hub_audit_logs, public.hub_storage_usage TO authenticated;

-- 2a. hub_projects_safe & work_members
DROP POLICY IF EXISTS "hub_projects_safe_select_policy" ON public.hub_projects_safe;
CREATE POLICY "hub_projects_safe_select_policy" ON public.hub_projects_safe FOR SELECT TO authenticated
USING ((SELECT public.is_super_admin()) OR (archived_at IS NULL AND public.can_access_hub_project(work_id)));

DROP POLICY IF EXISTS "work_members_select_policy" ON public.work_members;
CREATE POLICY "work_members_select_policy" ON public.work_members FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin()) OR user_id = (SELECT auth.uid())
    OR EXISTS (
        SELECT 1 FROM public.work_members AS mgr
        WHERE mgr.work_id = work_members.work_id AND mgr.user_id = (SELECT auth.uid()) AND mgr.member_role = 'manager'
          AND mgr.status = 'active' AND (mgr.expires_at IS NULL OR mgr.expires_at > now())
    )
);

DROP POLICY IF EXISTS "work_members_write_policy" ON public.work_members;
CREATE POLICY "work_members_write_policy" ON public.work_members FOR ALL TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (member_role IN ('employee', 'freelancer') AND EXISTS (SELECT 1 FROM public.work_members AS mgr WHERE mgr.work_id = work_members.work_id AND mgr.user_id = (SELECT auth.uid()) AND mgr.member_role = 'manager' AND mgr.status = 'active' AND (mgr.expires_at IS NULL OR mgr.expires_at > now())))
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (member_role IN ('employee', 'freelancer') AND can_access_financials = false AND can_file_escalations = false AND EXISTS (SELECT 1 FROM public.work_members AS mgr WHERE mgr.work_id = work_members.work_id AND mgr.user_id = (SELECT auth.uid()) AND mgr.member_role = 'manager' AND mgr.status = 'active' AND (mgr.expires_at IS NULL OR mgr.expires_at > now())))
);

-- 2b. work_tasks & hub_task_internal_notes
DROP POLICY IF EXISTS "work_tasks_select_policy" ON public.work_tasks;
CREATE POLICY "work_tasks_select_policy" ON public.work_tasks FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (public.can_access_hub_project(work_id) AND (is_client_visible = true OR EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = work_tasks.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role IN ('manager', 'employee', 'freelancer') AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now()))))
);

DROP POLICY IF EXISTS "work_tasks_insert_policy" ON public.work_tasks;
CREATE POLICY "work_tasks_insert_policy" ON public.work_tasks FOR INSERT TO authenticated
WITH CHECK ((SELECT public.is_super_admin()) OR EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = work_tasks.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())));

DROP POLICY IF EXISTS "work_tasks_update_policy" ON public.work_tasks;
CREATE POLICY "work_tasks_update_policy" ON public.work_tasks FOR UPDATE TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (public.can_access_hub_project(work_id) AND EXISTS (
        SELECT 1 FROM public.work_members AS wm
        WHERE wm.work_id = work_tasks.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())
          AND (wm.member_role = 'manager' OR (wm.member_role IN ('employee', 'freelancer') AND work_tasks.assignee_id = (SELECT auth.uid())) OR (wm.member_role IN ('client_primary', 'client_stakeholder') AND work_tasks.is_client_visible = true AND work_tasks.status = 'client_approval'))
    ))
)
WITH CHECK ((SELECT public.is_super_admin()) OR public.can_access_hub_project(work_id));

DROP POLICY IF EXISTS "work_tasks_delete_policy" ON public.work_tasks;
CREATE POLICY "work_tasks_delete_policy" ON public.work_tasks FOR DELETE TO authenticated
USING ((SELECT public.is_super_admin()) OR EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = work_tasks.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())));

DROP POLICY IF EXISTS "hub_task_internal_notes_staff_policy" ON public.hub_task_internal_notes;
CREATE POLICY "hub_task_internal_notes_staff_policy" ON public.hub_task_internal_notes FOR ALL TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR EXISTS (SELECT 1 FROM public.profiles AS p JOIN public.work_members AS wm ON wm.user_id = p.id AND wm.work_id = hub_task_internal_notes.work_id WHERE p.id = (SELECT auth.uid()) AND p.status = 'active' AND p.role <> 'client' AND p.account_domain = 'internal_crm' AND wm.member_role IN ('manager', 'employee', 'freelancer') AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now()))
)
WITH CHECK (
    (SELECT public.is_super_admin())
    OR (author_id = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.profiles AS p JOIN public.work_members AS wm ON wm.user_id = p.id AND wm.work_id = hub_task_internal_notes.work_id WHERE p.id = (SELECT auth.uid()) AND p.status = 'active' AND p.role <> 'client' AND p.account_domain = 'internal_crm' AND wm.member_role IN ('manager', 'employee', 'freelancer') AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())))
);

-- 2c. hub_channels, hub_channel_members, hub_messages, revisions, reactions, voice & drive
DROP POLICY IF EXISTS "hub_channels_select_policy" ON public.hub_channels;
CREATE POLICY "hub_channels_select_policy" ON public.hub_channels FOR SELECT TO authenticated USING (public.can_read_hub_channel(id));

DROP POLICY IF EXISTS "hub_channels_insert_policy" ON public.hub_channels;
CREATE POLICY "hub_channels_insert_policy" ON public.hub_channels FOR INSERT TO authenticated
WITH CHECK ((SELECT public.is_super_admin()) OR (channel_type <> 'super_admin_client_only' AND lower(slug) NOT IN ('financials', 'executive-retainer') AND EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = hub_channels.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now()))));

DROP POLICY IF EXISTS "hub_channels_update_policy" ON public.hub_channels;
CREATE POLICY "hub_channels_update_policy" ON public.hub_channels FOR UPDATE TO authenticated
USING ((SELECT public.is_super_admin()) OR (channel_type <> 'super_admin_client_only' AND EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = hub_channels.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now()))))
WITH CHECK ((SELECT public.is_super_admin()) OR channel_type <> 'super_admin_client_only');

DROP POLICY IF EXISTS "hub_channels_delete_policy" ON public.hub_channels;
CREATE POLICY "hub_channels_delete_policy" ON public.hub_channels FOR DELETE TO authenticated USING ((SELECT public.is_super_admin()));

DROP POLICY IF EXISTS "hub_channel_members_select_policy" ON public.hub_channel_members;
CREATE POLICY "hub_channel_members_select_policy" ON public.hub_channel_members FOR SELECT TO authenticated
USING ((SELECT public.is_super_admin()) OR (user_id = (SELECT auth.uid()) AND public.can_read_hub_channel(channel_id)) OR EXISTS (SELECT 1 FROM public.hub_channels AS ch JOIN public.work_members AS mgr ON mgr.work_id = ch.work_id WHERE ch.id = hub_channel_members.channel_id AND ch.channel_type <> 'super_admin_client_only' AND mgr.user_id = (SELECT auth.uid()) AND mgr.member_role = 'manager' AND mgr.status = 'active' AND (mgr.expires_at IS NULL OR mgr.expires_at > now())));

DROP POLICY IF EXISTS "hub_channel_members_write_policy" ON public.hub_channel_members;
CREATE POLICY "hub_channel_members_write_policy" ON public.hub_channel_members FOR ALL TO authenticated
USING ((SELECT public.is_super_admin()) OR user_id = (SELECT auth.uid()) OR EXISTS (SELECT 1 FROM public.hub_channels AS ch JOIN public.work_members AS mgr ON mgr.work_id = ch.work_id WHERE ch.id = hub_channel_members.channel_id AND ch.channel_type <> 'super_admin_client_only' AND mgr.user_id = (SELECT auth.uid()) AND mgr.member_role = 'manager' AND mgr.status = 'active' AND (mgr.expires_at IS NULL OR mgr.expires_at > now())))
WITH CHECK ((SELECT public.is_super_admin()) OR (user_id = (SELECT auth.uid()) AND public.can_read_hub_channel(channel_id)) OR EXISTS (SELECT 1 FROM public.hub_channels AS ch JOIN public.work_members AS mgr ON mgr.work_id = ch.work_id WHERE ch.id = hub_channel_members.channel_id AND ch.channel_type <> 'super_admin_client_only' AND mgr.user_id = (SELECT auth.uid()) AND mgr.member_role = 'manager' AND mgr.status = 'active' AND (mgr.expires_at IS NULL OR mgr.expires_at > now())));

DROP POLICY IF EXISTS "hub_messages_select_policy" ON public.hub_messages;
CREATE POLICY "hub_messages_select_policy" ON public.hub_messages FOR SELECT TO authenticated USING (deleted_at IS NULL AND public.can_read_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_messages_insert_policy" ON public.hub_messages;
CREATE POLICY "hub_messages_insert_policy" ON public.hub_messages FOR INSERT TO authenticated WITH CHECK (sender_id = (SELECT auth.uid()) AND public.can_write_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_messages_update_policy" ON public.hub_messages;
CREATE POLICY "hub_messages_update_policy" ON public.hub_messages FOR UPDATE TO authenticated USING (public.can_write_hub_channel(channel_id)) WITH CHECK (public.can_write_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_message_revisions_select_policy" ON public.hub_message_revisions;
CREATE POLICY "hub_message_revisions_select_policy" ON public.hub_message_revisions FOR SELECT TO authenticated
USING ((SELECT public.is_super_admin()) OR (public.can_read_hub_channel(channel_id) AND (revision_reason <> 'dlp_redaction' OR EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = hub_message_revisions.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())))));

DROP POLICY IF EXISTS "hub_message_reactions_select_policy" ON public.hub_message_reactions;
CREATE POLICY "hub_message_reactions_select_policy" ON public.hub_message_reactions FOR SELECT TO authenticated USING (public.can_read_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_message_reactions_insert_policy" ON public.hub_message_reactions;
CREATE POLICY "hub_message_reactions_insert_policy" ON public.hub_message_reactions FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()) AND public.can_write_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_message_reactions_delete_policy" ON public.hub_message_reactions;
CREATE POLICY "hub_message_reactions_delete_policy" ON public.hub_message_reactions FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()) AND public.can_write_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_voice_notes_select_policy" ON public.hub_voice_notes;
CREATE POLICY "hub_voice_notes_select_policy" ON public.hub_voice_notes FOR SELECT TO authenticated USING (public.can_read_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_voice_notes_insert_policy" ON public.hub_voice_notes;
CREATE POLICY "hub_voice_notes_insert_policy" ON public.hub_voice_notes FOR INSERT TO authenticated WITH CHECK (uploader_id = (SELECT auth.uid()) AND public.can_write_hub_channel(channel_id));

DROP POLICY IF EXISTS "hub_drive_links_select_policy" ON public.hub_drive_links;
CREATE POLICY "hub_drive_links_select_policy" ON public.hub_drive_links FOR SELECT TO authenticated USING ((channel_id IS NOT NULL AND public.can_read_hub_channel(channel_id)) OR (channel_id IS NULL AND public.can_access_hub_project(work_id)));

DROP POLICY IF EXISTS "hub_drive_links_write_policy" ON public.hub_drive_links;
CREATE POLICY "hub_drive_links_write_policy" ON public.hub_drive_links FOR ALL TO authenticated
USING ((SELECT public.is_super_admin()) OR (channel_id IS NOT NULL AND public.can_write_hub_channel(channel_id)) OR EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = hub_drive_links.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())))
WITH CHECK (created_by = (SELECT auth.uid()) AND ((channel_id IS NOT NULL AND public.can_write_hub_channel(channel_id)) OR (channel_id IS NULL AND public.can_access_hub_project(work_id))));

-- 2d. DLP Whitelist, DLP Incidents, Escalations, Storage Usage & Audit Logs
DROP POLICY IF EXISTS "hub_dlp_whitelist_mgmt_policy" ON public.hub_dlp_whitelist;
CREATE POLICY "hub_dlp_whitelist_mgmt_policy" ON public.hub_dlp_whitelist FOR ALL TO authenticated
USING ((SELECT public.is_super_admin()) OR EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = hub_dlp_whitelist.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())))
WITH CHECK ((SELECT public.is_super_admin()) OR EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = hub_dlp_whitelist.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())));

DROP POLICY IF EXISTS "hub_dlp_incidents_select_policy" ON public.hub_dlp_incidents;
CREATE POLICY "hub_dlp_incidents_select_policy" ON public.hub_dlp_incidents FOR SELECT TO authenticated
USING ((SELECT public.is_super_admin()) OR EXISTS (SELECT 1 FROM public.hub_channels AS ch JOIN public.work_members AS wm ON wm.work_id = ch.work_id WHERE ch.id = hub_dlp_incidents.channel_id AND ch.channel_type <> 'super_admin_client_only' AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())));

DROP POLICY IF EXISTS "hub_dlp_incidents_update_policy" ON public.hub_dlp_incidents;
CREATE POLICY "hub_dlp_incidents_update_policy" ON public.hub_dlp_incidents FOR UPDATE TO authenticated
USING ((SELECT public.is_super_admin()) OR EXISTS (SELECT 1 FROM public.hub_channels AS ch JOIN public.work_members AS wm ON wm.work_id = ch.work_id WHERE ch.id = hub_dlp_incidents.channel_id AND ch.channel_type <> 'super_admin_client_only' AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())))
WITH CHECK (reviewed_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS "hub_escalations_select_policy" ON public.hub_escalations;
CREATE POLICY "hub_escalations_select_policy" ON public.hub_escalations FOR SELECT TO authenticated
USING (
    (SELECT public.is_super_admin())
    OR (target_scope = 'super_admin_only' AND raised_by = (SELECT auth.uid()) AND public.can_access_hub_project(work_id))
    OR (target_scope = 'manager_and_admin' AND category NOT IN ('manager_complaint', 'billing_dispute') AND public.can_access_hub_project(work_id) AND EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = hub_escalations.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role IN ('manager', 'client_primary', 'client_stakeholder') AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now())))
);

DROP POLICY IF EXISTS "hub_escalations_insert_policy" ON public.hub_escalations;
CREATE POLICY "hub_escalations_insert_policy" ON public.hub_escalations FOR INSERT TO authenticated
WITH CHECK (raised_by = (SELECT auth.uid()) AND public.can_access_hub_project(work_id) AND EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = hub_escalations.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now()) AND (wm.member_role = 'client_primary' OR (wm.member_role = 'client_stakeholder' AND wm.can_file_escalations = true))));

DROP POLICY IF EXISTS "hub_escalations_update_policy" ON public.hub_escalations;
CREATE POLICY "hub_escalations_update_policy" ON public.hub_escalations FOR UPDATE TO authenticated
USING ((SELECT public.is_super_admin()) OR (raised_by = (SELECT auth.uid()) AND public.can_access_hub_project(work_id) AND status = 'pending_verification') OR (target_scope = 'manager_and_admin' AND category NOT IN ('manager_complaint', 'billing_dispute') AND EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = hub_escalations.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now()))))
WITH CHECK ((SELECT public.is_super_admin()) OR (raised_by = (SELECT auth.uid()) AND status IN ('resolved', 'reopened')) OR (target_scope = 'manager_and_admin' AND category NOT IN ('manager_complaint', 'billing_dispute')));

DROP POLICY IF EXISTS "hub_storage_usage_select_policy" ON public.hub_storage_usage;
CREATE POLICY "hub_storage_usage_select_policy" ON public.hub_storage_usage FOR SELECT TO authenticated USING ((SELECT public.is_super_admin()) OR user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "hub_audit_logs_select_policy" ON public.hub_audit_logs;
CREATE POLICY "hub_audit_logs_select_policy" ON public.hub_audit_logs FOR SELECT TO authenticated
USING ((SELECT public.is_super_admin()) OR (confidential_scope = 'standard' AND EXISTS (SELECT 1 FROM public.work_members AS wm WHERE wm.work_id = hub_audit_logs.work_id AND wm.user_id = (SELECT auth.uid()) AND wm.member_role = 'manager' AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now()))));

-- 3. Realtime Private Broadcast RLS & Triggers (zero postgres_changes overhead)
DO $$
BEGIN
    IF to_regclass('realtime.messages') IS NOT NULL THEN
        ALTER TABLE realtime.messages ENABLE ROW LEVEL SECURITY;

        DROP POLICY IF EXISTS "hub_realtime_messages_select" ON realtime.messages;
        CREATE POLICY "hub_realtime_messages_select" ON realtime.messages FOR SELECT TO authenticated
        USING (
            (realtime.topic() ~ '^hub:channel:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND public.can_read_hub_channel(split_part(realtime.topic(), ':', 3)::uuid))
            OR (realtime.topic() ~ '^hub:project:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND public.can_access_hub_project(split_part(realtime.topic(), ':', 3)::uuid))
            OR (realtime.topic() ~ '^hub:user:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' AND split_part(realtime.topic(), ':', 3)::uuid = (SELECT auth.uid()) AND EXISTS (SELECT 1 FROM public.profiles AS p WHERE p.id = (SELECT auth.uid()) AND p.status = 'active'))
        );

        DROP POLICY IF EXISTS "hub_realtime_messages_insert_deny" ON realtime.messages;
        CREATE POLICY "hub_realtime_messages_insert_deny" ON realtime.messages FOR INSERT TO authenticated WITH CHECK (false);
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.broadcast_hub_channel_changes()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, realtime, pg_temp AS $$
DECLARE v_channel_id UUID := COALESCE(NEW.channel_id, OLD.channel_id);
BEGIN
    IF to_regnamespace('realtime') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'realtime' AND p.proname = 'broadcast_changes') THEN
        PERFORM realtime.broadcast_changes('hub:channel:' || v_channel_id::text, TG_OP, TG_OP, TG_TABLE_NAME, TG_TABLE_SCHEMA, NEW, OLD);
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_broadcast_hub_messages ON public.hub_messages;
CREATE TRIGGER trg_broadcast_hub_messages AFTER INSERT OR UPDATE ON public.hub_messages FOR EACH ROW EXECUTE FUNCTION public.broadcast_hub_channel_changes();

DROP TRIGGER IF EXISTS trg_broadcast_hub_reactions ON public.hub_message_reactions;
CREATE TRIGGER trg_broadcast_hub_reactions AFTER INSERT OR DELETE ON public.hub_message_reactions FOR EACH ROW EXECUTE FUNCTION public.broadcast_hub_channel_changes();

CREATE OR REPLACE FUNCTION public.broadcast_hub_project_changes()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, realtime, pg_temp AS $$
DECLARE v_work_id UUID := COALESCE(NEW.work_id, OLD.work_id);
BEGIN
    IF TG_TABLE_NAME = 'work_tasks' AND NOT COALESCE(NEW.is_client_visible, false) AND NOT COALESCE(OLD.is_client_visible, false) THEN
        RETURN COALESCE(NEW, OLD);
    END IF;
    IF to_regnamespace('realtime') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'realtime' AND p.proname = 'broadcast_changes') THEN
        PERFORM realtime.broadcast_changes('hub:project:' || v_work_id::text, TG_OP, TG_OP, TG_TABLE_NAME, TG_TABLE_SCHEMA, NEW, OLD);
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_broadcast_hub_projects_safe ON public.hub_projects_safe;
CREATE TRIGGER trg_broadcast_hub_projects_safe AFTER UPDATE OF hub_enabled, client_progress_percent, delivery_stage, health_status, milestones ON public.hub_projects_safe FOR EACH ROW EXECUTE FUNCTION public.broadcast_hub_project_changes();

DROP TRIGGER IF EXISTS trg_broadcast_hub_visible_tasks ON public.work_tasks;
CREATE TRIGGER trg_broadcast_hub_visible_tasks AFTER INSERT OR UPDATE OR DELETE ON public.work_tasks FOR EACH ROW EXECUTE FUNCTION public.broadcast_hub_project_changes();

-- 4. Private Storage Bucket 'hub-media' & RLS
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('hub-media', 'hub-media', false, 2621440, ARRAY['audio/mp4', 'audio/webm', 'audio/ogg'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 2621440, allowed_mime_types = ARRAY['audio/mp4', 'audio/webm', 'audio/ogg'];

DROP POLICY IF EXISTS "hub_media_select_policy" ON storage.objects;
CREATE POLICY "hub_media_select_policy" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'hub-media' AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$' AND EXISTS (SELECT 1 FROM public.hub_channels AS ch WHERE ch.id = (storage.foldername(name))[2]::uuid AND ch.work_id = (storage.foldername(name))[1]::uuid) AND public.can_read_hub_channel((storage.foldername(name))[2]::uuid));

DROP POLICY IF EXISTS "hub_media_insert_policy" ON storage.objects;
CREATE POLICY "hub_media_insert_policy" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'hub-media' AND name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(m4a|mp4|webm|ogg)$' AND EXISTS (SELECT 1 FROM public.hub_channels AS ch WHERE ch.id = (storage.foldername(name))[2]::uuid AND ch.work_id = (storage.foldername(name))[1]::uuid) AND public.can_write_hub_channel((storage.foldername(name))[2]::uuid) AND EXISTS (SELECT 1 FROM public.hub_storage_usage AS su WHERE su.storage_path = name AND su.user_id = (SELECT auth.uid()) AND su.work_id = (storage.foldername(name))[1]::uuid AND su.channel_id = (storage.foldername(name))[2]::uuid AND su.status = 'reserved' AND su.expires_at > now()));

DROP POLICY IF EXISTS "hub_media_update_policy" ON storage.objects;
CREATE POLICY "hub_media_update_policy" ON storage.objects FOR UPDATE TO authenticated USING (false) WITH CHECK (false);

DROP POLICY IF EXISTS "hub_media_delete_policy" ON storage.objects;
CREATE POLICY "hub_media_delete_policy" ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'hub-media' AND (SELECT public.is_super_admin()));

-- 5. Masked Participant Directory & Channel Bootstrap RPCs
CREATE OR REPLACE FUNCTION public.hub_participant_directory(p_work_id UUID)
RETURNS TABLE (user_id UUID, public_display_alias TEXT, avatar_url TEXT, hub_badge_role TEXT, discipline_tag TEXT, can_direct_message_client BOOLEAN)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
BEGIN
    IF auth.uid() IS NULL OR NOT public.can_access_hub_project(p_work_id) THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE = '42501'; END IF;
    RETURN QUERY
    SELECT wm.user_id, wm.public_display_alias, p.avatar_url, wm.member_role AS hub_badge_role, wm.discipline_tag, wm.can_direct_message_client
    FROM public.work_members AS wm JOIN public.profiles AS p ON p.id = wm.user_id
    WHERE wm.work_id = p_work_id AND wm.status = 'active' AND (wm.expires_at IS NULL OR wm.expires_at > now()) AND p.status = 'active'
    UNION
    SELECT p.id AS user_id, split_part(btrim(p.full_name), ' ', 1) || ' · Marca Ubi Leadership' AS public_display_alias, p.avatar_url, 'admin'::TEXT, 'general'::TEXT, false
    FROM public.profiles AS p
    WHERE p.role = 'admin' AND p.account_domain = 'internal_crm' AND p.status = 'active'
      AND NOT EXISTS (SELECT 1 FROM public.work_members AS wm2 WHERE wm2.work_id = p_work_id AND wm2.user_id = p.id)
      AND (EXISTS (SELECT 1 FROM public.client_works AS cw WHERE cw.id = p_work_id AND p.id IN (cw.hub_enabled_by, cw.account_lead_id, cw.creative_lead_id, cw.tech_lead_id))
           OR EXISTS (SELECT 1 FROM public.hub_messages AS hm WHERE hm.work_id = p_work_id AND hm.sender_id = p.id))
    ORDER BY hub_badge_role ASC, public_display_alias ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.hub_participant_directory(UUID) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.hub_participant_directory(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.bootstrap_project_hub_channels(p_work_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, auth, pg_temp AS $$
DECLARE v_uid UUID := auth.uid();
BEGIN
    IF current_setting('role', true) IN ('authenticated', 'anon') AND NOT public.is_super_admin() THEN
        RAISE EXCEPTION 'Only Super Admin may bootstrap project Client Hub channels.' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.hub_channels (work_id, slug, name, description, channel_type, discipline_tag, created_by)
    VALUES
        (p_work_id, 'general', '#general', 'Project kickoffs, weekly updates, and milestone alignment.', 'public_project', 'general', v_uid),
        (p_work_id, 'design', '#design', 'Creative direction, UI/UX reviews, and Figma/Drive deliverables.', 'public_project', 'design', v_uid),
        (p_work_id, 'development', '#development', 'Engineering builds, staging previews, and QA releases.', 'public_project', 'development', v_uid),
        (p_work_id, 'internal-ops', '#internal-ops', 'Agency-only sprint coordination. Invisible to external clients.', 'team_internal', 'ops', v_uid),
        (p_work_id, 'financials', '#financials', 'Confidential Super Admin & Primary Client billing and commercial room.', 'super_admin_client_only', NULL, v_uid)
    ON CONFLICT (work_id, slug) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.bootstrap_project_hub_channels(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bootstrap_project_hub_channels(UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
```


---

## 7. TypeScript Domain Contracts, Zod Validation & Server Action / API Contracts

### 7.1 `src/types/client-hub.ts` (Strict Domain Contracts — Zero `any`)

```ts
import type { ClientWorkDeliveryStage, ClientWorkHealthStatus, CrmUserRole } from '@/types/crm';

export type AccountDomain = 'internal_crm' | 'client_hub';
export type HubPlatformRole = CrmUserRole | 'employee' | 'freelancer' | 'client';
export type WorkMemberRole = 'manager' | 'employee' | 'freelancer' | 'client_primary' | 'client_stakeholder';
export type WorkMemberStatus = 'active' | 'expired' | 'revoked';
export type HubChannelType = 'public_project' | 'team_internal' | 'super_admin_client_only' | 'direct_monitored';
export type HubDisciplineTag = 'general' | 'design' | 'development' | 'qa' | 'strategy' | 'ops';
export type WorkTaskStatus =
  | 'todo'
  | 'in_progress'
  | 'in_review'
  | 'client_approval'
  | 'revision_requested'
  | 'client_approved'
  | 'completed';
export type HubMessageKind = 'text' | 'voice_note' | 'drive_share' | 'system_event' | 'milestone_card';
export type HubReactionEmoji = '👍' | '✅' | '❤️' | '🔥' | '👀' | '🙌';
export type HubDriveResourceType = 'file' | 'document' | 'spreadsheet' | 'presentation' | 'folder';
export type HubVoiceMimeType = 'audio/mp4' | 'audio/webm' | 'audio/ogg';
export type HubDlpClientMode = 'hard_redact' | 'flag_and_alert';
export type HubEscalationCategory =
  | 'delivery_delay'
  | 'quality_concern'
  | 'access_issue'
  | 'billing_dispute'
  | 'manager_complaint'
  | 'other';
export type HubEscalationStatus =
  | 'submitted'
  | 'acknowledged'
  | 'in_remediation'
  | 'pending_verification'
  | 'reopened'
  | 'super_admin_locked'
  | 'resolved';
export type HubEscalationTargetScope = 'manager_and_admin' | 'super_admin_only';
export type HubDlpIncidentType =
  | 'phone_number'
  | 'email_address'
  | 'whatsapp_link'
  | 'telegram_link'
  | 'external_booking_link'
  | 'obfuscated_contact';

export type HubErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'HUB_DISABLED'
  | 'SEAT_EXPIRED_OR_REVOKED'
  | 'TEMP_PASSWORD_EXPIRED'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'STORAGE_QUOTA_EXCEEDED'
  | 'INVALID_AUDIO_BINARY'
  | 'EDIT_WINDOW_EXPIRED'
  | 'DLP_LOCKED'
  | 'CONFLICT'
  | 'INTERNAL_ERROR';

export interface HubActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  code?: HubErrorCode;
  validationErrors?: Record<string, string>;
}

/** Stripped trigger-synced project card (omits contract_value, lead_id, and internal notes). */
export interface HubProjectSafe {
  work_id: string;
  project_code: string;
  client_display_name: string;
  company: string | null;
  service_scope: string;
  delivery_stage: ClientWorkDeliveryStage;
  health_status: ClientWorkHealthStatus;
  client_progress_percent: number;
  hub_enabled: boolean;
  dlp_client_mode: HubDlpClientMode;
  kickoff_date: string;
  target_delivery_date: string | null;
  updated_at: string;
}

/** Returned by SECURITY DEFINER public.hub_participant_directory(p_work_id) with zero email/phone PII. */
export interface HubParticipantDirectoryEntry {
  user_id: string;
  public_display_alias: string;
  avatar_url: string | null;
  hub_badge_role: string;
  discipline_tag: HubDisciplineTag | null;
  can_direct_message_client: boolean;
}

export interface WorkMemberItem {
  id: string;
  work_id: string;
  user_id: string;
  member_role: WorkMemberRole;
  discipline_tag: HubDisciplineTag | null;
  public_display_alias: string;
  can_access_financials: boolean;
  can_direct_message_client: boolean;
  can_file_escalations: boolean;
  status: WorkMemberStatus;
  expires_at: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkTaskItem {
  id: string;
  work_id: string;
  milestone_id: string;
  assignee_id: string | null;
  assignee_alias: string | null;
  title: string;
  description: string | null;
  status: WorkTaskStatus;
  is_client_visible: boolean;
  client_summary: string | null;
  deliverable_drive_url: string | null;
  brand_assets_meta: Record<string, string>;
  revision_feedback: string | null;
  sort_order: number;
  due_date: string | null;
  client_approved_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HubChannelItem {
  id: string;
  work_id: string;
  slug: string;
  name: string;
  description: string | null;
  channel_type: HubChannelType;
  discipline_tag: HubDisciplineTag | null;
  is_archived: boolean;
  unread_count: number;
  last_message_at: string | null;
}

export interface HubVoiceNoteMetadata {
  id: string;
  storage_path: string;
  mime_type: HubVoiceMimeType;
  byte_size: number;
  duration_ms: number;
  waveform_peaks: ReadonlyArray<number>;
}

export interface HubDriveLinkMetadata {
  id: string;
  drive_file_id: string;
  resource_type: HubDriveResourceType;
  canonical_url: string;
  preview_embed_url: string;
  title: string;
  is_restricted_hint: boolean;
}

export interface HubReactionSummary {
  emoji: HubReactionEmoji;
  count: number;
  reacted_by_me: boolean;
  user_ids: string[];
}

export interface HubMessageItem {
  id: string;
  channel_id: string;
  work_id: string;
  sender_id: string;
  sender_display_snapshot: string;
  sender_role_snapshot: string;
  message_kind: HubMessageKind;
  body: string;
  parent_message_id: string | null;
  quoted_message_id: string | null;
  client_nonce: string;
  reply_count: number;
  last_reply_at: string | null;
  reply_participant_ids: string[];
  is_pinned: boolean;
  dlp_flagged: boolean;
  edited_at: string | null;
  created_at: string;
  reactions: HubReactionSummary[];
  voice_note: HubVoiceNoteMetadata | null;
  drive_links: HubDriveLinkMetadata[];
  is_optimistic?: boolean;
}

export interface HubEscalationItem {
  id: string;
  escalation_code: string;
  work_id: string;
  raised_by: string | null;
  category: HubEscalationCategory;
  severity: 'low' | 'medium' | 'high' | 'critical';
  target_scope: HubEscalationTargetScope;
  status: HubEscalationStatus;
  subject: string;
  description: string;
  message_id: string | null;
  assigned_to: string | null;
  sla_due_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
  resolution_summary: string | null;
  created_at: string;
  updated_at: string;
}

export interface HubRealtimeBroadcastEvent {
  type:
    | 'message_created'
    | 'message_updated'
    | 'message_deleted'
    | 'reaction_toggled'
    | 'channel_reclassified'
    | 'access_revoked'
    | 'escalation_updated'
    | 'dlp_alert';
  workId: string;
  channelId?: string;
  targetUserId?: string;
  payload?: unknown;
}
```

### 7.2 Canonical Validators, DLP & Drive Parser (`src/app/lib/client-hub-schemas.ts`)
Pure TypeScript module (`zero 'use server'`, `zero DB/DOM calls`):
- **Constants:** `HUB_REACTION_EMOJIS = ['👍', '✅', '❤️', '🔥', '👀', '🙌'] as const`, `MAX_VOICE_DURATION_MS = 120_000`, `VOICE_WARNING_AT_MS = 110_000`, `MIN_VOICE_DURATION_MS = 800`, `MAX_VOICE_BYTES = 2_621_440` (`2.5 MiB`), `VOICE_WAVEFORM_BAR_COUNT = 64`, `HUB_STORAGE_ALERT_BYTES = 681_574_400` (`650 MiB`), `HUB_STORAGE_SOFT_CAP_BYTES = 838_860_800` (`800 MiB`), `DLP_REDACTION_PLACEHOLDER = '[Contact info redacted — keep project communication inside Marca Ubi Hub]'`.
- **`isSafeHttpUrl(raw)`:** Rejects empty strings, ASCII control characters, embedded credentials, and non-HTTP/HTTPS protocols. Reused by both `WorkDetailWorkspaceClient.tsx` and Hub components.
- **`parseGoogleDriveUrl(rawUrl)`:** Accepts only `https://drive.google.com` or `https://docs.google.com`; parses `?resourcekey=...` (`/^[A-Za-z0-9_-]{6,64}$/`); matches `/document/d/`, `/spreadsheets/d/`, `/presentation/d/`, `/folders/`, `/file/d/`, `/open?id=`, `/uc?id=`, returning `{ raw_url, canonical_url, preview_embed_url, drive_file_id, resource_type, resource_key }`.
- **`verifyAudioMagicBytes(bytes, mime)`:** Rejects `< 12` bytes or HTML/SVG/script preambles; enforces `ftyp` at `[4..7]` for `audio/mp4`, EBML `1A 45 DF A3` at `[0..3]` for `audio/webm`, and `OggS` at `[0..3]` for `audio/ogg`.
- **`scanHubTextForDlp(text, whitelistValues)`:**
  1. Applies `.normalize('NFKC')` + strips `/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF\u00AD]/g`.
  2. Canonicalizes `[at]`, `(at)`, `{at}`, `[dot]` obfuscation and collapses spaced/spelled-out digits (`>= 4` number words `zero..nine`, `oh`) while **explicitly exempting** ISO dates (`YYYY-MM-DD`), `PRJ-\d+`, `ESC-\d+`, `LD-\d+`, and currency literals (`₹[0-9,]+`, `\$[0-9,]+`).
  3. Exempts project `hub_dlp_whitelist` brand-copy values; flags phones (`7–15` digits), emails, `wa.me/`, `chat.whatsapp.com/`, `t.me/`, `calendly.com/`, and `linkedin.com/in/`.
- **Action Input Schemas:** Strictly validates `toggleClientHubSchema`, `provisionClientHubSeatSchema`, `revokeHubMemberSchema`, `issueHubPasswordResetSchema`, `assignWorkMemberSchema`, `upsertWorkTaskSchema`, `updateMyDeskTaskStatusSchema`, `clientRespondDeliverableSchema`, `addTaskInternalNoteSchema`, `requestVoiceUploadSlotSchema`, `sendHubMessageSchema`, `toggleReactionSchema`, `editOrSoftDeleteHubMessageSchema`, `reclassifyChannelSchema`, `createMonitoredDirectThreadSchema`, `interveneAsManagerSchema`, `createHubEscalationSchema`, and `updateEscalationStatusSchema`.

### 7.3 Server Actions (`src/app/actions/*.ts` — Strict Next.js 16 `'use server'` Boundaries)
> **Boundary Rule (`verify-server-action-boundaries.ts`):** Files in `src/app/actions/` MUST export **ONLY `async function`**, `export type`, or `export interface`.

1. **`src/app/actions/client-hub-admin.ts`:**
   - `toggleClientHubAction(input)` — Super Admin ONLY; runs `bootstrap_project_hub_channels(workId)` when enabling; broadcasts `access_revoked` on `hub:project:{workId}`, runs `adminClient.auth.admin.signOut(uid, 'global')` for zero-project orphaned clients on Kill Switch, and logs `hub_audit_logs`.
   - `provisionClientHubSeatAction(input)` — Super Admin ONLY; two-phase Auth `createUser` (`account_domain: 'client_hub'`, `allowed_tabs: []`, `client_temp_password_expires_at = +72h`) + compensating `deleteUser` rollback on failure; dispatches Custom SMTP invite via `src/app/lib/hub-email-relay.ts` (`notifications@hub.marcaubi.com`).
   - `revokeHubMemberAction(input)` & `issueHubPasswordResetAction(input)` — immediate `work_members` revocation, Realtime `access_revoked`, and global refresh token purge.
2. **`src/app/actions/client-hub-tasks.ts`:**
   - `assignWorkMemberAction(input)`, `upsertWorkTaskAction(input)`, `updateMyDeskTaskStatusAction(input)`, `clientRespondDeliverableAction(input)` (triggers atomic task approval + `#design`/`#development` milestone card + deterministic progress recomputation), `addTaskInternalNoteAction(input)` (rejects clients).
3. **`src/app/actions/client-hub-messaging.ts`:**
   - `requestVoiceUploadSlotAction(input)` (filename DLP check, UUID path, `reserve_hub_media_slot()` RPC, signed PUT URL), `sendHubMessageAction(input)` (`client_nonce` deduplication, magic-byte validation on voice ID, Drive `/api/hub/drive/unfurl` check, Layer-2 DLP classifier + `hub_dlp_whitelist`, `FOR SHARE` PG insert lock, broadcast), `toggleReactionAction(input)`, `editOrSoftDeleteHubMessageAction(input)` (`15m` limit + `dlp_flagged` lock), `reclassifyChannelAction(input)` (Super Admin ONLY), `createMonitoredDirectThreadAction(input)`, `interveneAsManagerAction(input)`, and `getSignedVoicePlaybackUrlAction(input)` (`300s` TTL).
4. **`src/app/actions/client-hub-escalations.ts`:**
   - `createHubEscalationAction(input)` (`manager_complaint`/`billing_dispute` pinned to `super_admin_only`, `+4h`/`+24h` SLA deadline, excludes Managers from email/Realtime when `super_admin_only`), `updateEscalationStatusAction(input)`, `getHubInboxOverviewAction()` (runs strictly under caller's SSR cookie client so Postgres RLS automatically hides `#financials` and `super_admin_only` tickets from Managers).

### 7.4 API Routes & Browser Realtime Engine
- **`POST /api/hub/media/upload-url` & `GET /api/hub/media/signed-url`:** Wrapper REST handlers enforcing rate limits, magic bytes, `300s` signed playback with `X-Content-Type-Options: nosniff`, and HTTP `413` quota lock passthrough.
- **`POST /api/hub/drive/unfurl`:** Authenticated `3s` `redirect: 'manual'` probe catching Google auth walls (`accounts.google.com`) and setting `is_restricted_hint = true`.
- **`GET /api/hub/cron/keepalive-and-sweep`:** Constant-time `CRON_SECRET` Bearer guard calling `sweep_stale_hub_media_reservations()` + `hub_keepalive_ping()` every `48` hours (`< 20ms`).
- **Browser Realtime (`useHubRealtime.ts`):** Caps WebSockets at **max 2 private Broadcast topics per tab** (`hub:project:${workId}` and active `hub:channel:${channelId}`), awaits `removeChannel(prev)` before switching channels, uses keyset pagination `get_hub_channel_feed(..., LIMIT 50)`, and purges IndexedDB + `localStorage` drafts on `access_revoked`.

---

## 8. Exhaustive Edge-Case & Failure Mode Matrix (Cases #1 – #32)

| # | Domain | Concrete Edge-Case Trigger | Failure Impact Without Mitigation | Production Code-Level Mitigation & Guard | Target File / Artifact | Sprint |
|---|---|---|---|---|---|---|
| **1** | Security | Active Client has Hub tab open when Super Admin flips **Kill Switch OFF** or revokes seat. | Open browser holds stale JWT until expiry, allowing queued reads/posts. | Instant Realtime `access_revoked` evicts tab + clears IndexedDB; DB `auth.admin.signOut(uid, 'global')` kills refresh tokens; `FOR SHARE` insert lock blocks queued writes (`42501`). | `client-hub-admin.ts`, `useHubRealtime.ts`, `Migration 3/5` | Sprint 2 / 4 |
| **2** | Security | Contractor `expires_at` timestamp passes mid-afternoon during active project chat. | Expired freelancer continues sending messages or reading specs. | `can_read_hub_channel()` & `can_access_hub_project()` check `(expires_at IS NULL OR expires_at > now())`; past historical snapshots remain cleanly attributed to original display alias. | `Migration 2/5` (`can_read_hub_channel`) | Sprint 1 / 2 |
| **3** | Security | Client owns `PRJ-101` (`Hub ON`), calls API or URL for sibling `PRJ-102` (disabled or unowned). | Cross-client deliverable/IP exposure. | All queries scope through `work_members` (`status = 'active'`) + `hub_enabled = true`; sibling projects return `0` rows / `404`. | `Migration 5`, `client-hub-tasks.ts` | Sprint 1 |
| **4** | Security | Multi-seat stakeholder (`client_stakeholder`, e.g., QA Lead) shouldn't view `#financials`. | Sub-seat reads confidential commercial billing terms. | `client_primary` receives automatic `#financials` grant; `client_stakeholder` stays denied unless `can_access_financials = true` toggled by Super Admin. | `Migration 2/5` (`work_members`) | Sprint 1 / 2 |
| **5** | Auth | Lead converts to `client_works`; Super Admin has **NOT** enabled Client Hub. | External onboarding emails fire prematurely or empty portal leaks. | `hub_enabled BOOLEAN NOT NULL DEFAULT false`; zero channels/seats exist until Super Admin explicitly toggles ON. | `Migration 2` (`client_works`), `bootstrap_project_hub_channels` | Sprint 1 / 2 |
| **6** | Security | Super Admin downgrades Manager $\rightarrow$ Viewer/Employee mid-session, or attempts self-demote on sole admin. | Demoted user keeps active JWT or locks out system admin access. | `updateTeamUserRole` fires `signOut(uid, 'global')` + syncs `app_metadata`; existing `trg_protect_sole_admin` prevents last-admin lockout. | `src/app/actions/team.ts` | Sprint 2 |
| **7** | Auth | Unactivated 20-char temp password left unused for 10 days, or attacker brute-forces `/hub/login`. | Dormant credential theft or unlimited password guessing. | `client_temp_password_expires_at` (`72h` TTL) rejected by `hubLoginAction`; `auth-rate-limit.ts` imposes `1,500ms` delay at 4–5 failures and 15-min lockout at 6+. | `auth.ts`, `hubAuth.ts`, `Migration 1` | Sprint 2 |
| **8** | Privacy | Client logs out or gets evicted on a shared conference-room laptop with unsent message/voice drafts. | Next user sees cached text or IndexedDB voice recordings. | Logout & `access_revoked` wipe `localStorage` draft keys, clear IndexedDB `marca-hub-drafts`, revoke ObjectURLs & playback signed-URL cache. | `HubRootClientProvider.tsx`, `voiceDraftStorage.ts` | Sprint 2 / 5 |
| **9** | RBAC | Project Manager uses browser console/Postman to query `#financials` or subscribe to its WebSocket. | Agency PM leaks executive billing discussions or retainer rates. | `can_read_hub_channel()` returns `false` for all non-Admin staff on `super_admin_client_only`; `realtime.messages` RLS rejects WebSocket subscription (`CHANNEL_ERROR`); topic isolated to `hub:channel:{id}`. | `Migration 5` (`can_read_hub_channel`, `realtime.messages`) | Sprint 1 / 4 |
| **10** | RBAC | Project Manager attempts SQL `INSERT`/`UPDATE` to create `#financials` or reclassify channel. | Privilege escalation bypassing UI restrictions. | `guard_financials_channel_privilege` trigger + `hub_channels` RLS raise SQLSTATE `42501` unless `public.is_super_admin()`. | `Migration 3/5` | Sprint 1 |
| **11** | PII / Fin | Client/Freelancer hits PostgREST querying `client_works.contract_value`, `leads`, `agency_settings`, or `profiles.email`. | Freelancer discovers agency agency margins, deal value, and client direct contacts. | `client_works`, `leads`, `agency_settings`, `lead_sources`, `funnel_statuses` locked strictly behind `is_active_crm_staff()`; portal queries read only `hub_projects_safe` & `hub_participant_directory()`. | `Migration 1/2/5` | Sprint 0 / 1 |
| **12** | Auth / Nav | Client/Employee manually types `/admin/leads`, `/api/sales-funnel/kpis`, or CRM Server Action. | Cross-portal access via legacy `role !== 'viewer'` checks. | Sprint 0 replaces every negative viewer guard with `isCrmWriteRole()`; `src/proxy.ts` enforces `account_domain` partition redirects (`307`). | `src/proxy.ts`, `team-permissions-config.ts`, Actions | Sprint 0 |
| **13** | RBAC | Channel reclassified mid-project (`public_project` $\rightarrow$ `team_internal` / `#financials`). | Excluded participant retains open chat screen until refresh. | `reclassifyChannelAction` Super Admin ONLY $\rightarrow$ emits `channel_reclassified` Broadcast $\rightarrow$ active clients immediately purge feed & route to `#general`. | `client-hub-messaging.ts`, `useHubRealtime.ts` | Sprint 4 |
| **14** | Privacy | Cross-project 1:1 DM attempt (`Participant A` tries opening DM with un-enrolled designer from Project B). | Freelancer receives unsolicited direct threads outside contract scope. | `createMonitoredDirectThreadAction` enforces active `work_members` + `can_direct_message_client = true` on `workId`, returning `403`. | `client-hub-messaging.ts`, `Migration 3` | Sprint 3 / 4 |
| **15** | Security | Client views Task progress containing internal `at_risk` escalation notes or developer debug logs. | Internal margin/blame debates exposed to customer. | `work_tasks.is_client_visible` + `client_summary` filter external output; `hub_task_internal_notes` RLS hard-denies `role = 'client'` unconditionally. | `Migration 2/5` | Sprint 1 / 3 |
| **16** | DLP | Contractor obfuscates phone/email (`9\u200B8 7 6...`, `nine eight...`, `user [at] gmail dot com`, `wa.me/`). | Platform circumvention; unmonitored off-platform side deals. | 3-Layer Anti-Bypass DLP (live banner, server NFKC/spelled-digit normalizer, PG trigger strips zero-width chars) redacts, flags `dlp_flagged=true`, locks edit, alerts PM. | `client-hub-schemas.ts`, `client-hub-messaging.ts`, `Migration 3` | Sprint 6 |
| **17** | Security | Malicious SVG/HTML/JS disguised as `.mp4`/`.pdf`, or PII hidden in uploaded filename (`call_98765.pdf`). | Stored XSS or filename-based contact bypass. | Filename DLP check, random UUID object key, `verifyAudioMagicBytes` checks first 16 bytes (`ftyp`/`WebM`/`OggS`), invalid objects auto-deleted + `nosniff`. | `upload-url/route.ts`, `signed-url/route.ts`, `client-hub-schemas.ts` | Sprint 5 |
| **18** | Trust | Freelancer claims PM can't read 1:1 DM, OR Manager silently reads/replies without client knowing. | Perceived hidden spying or surprise PM intervention. | Every `direct_monitored` thread displays permanent non-dismissible **`Monitored by Project Manager · Quality & Audit Protected`** header; PM replies emit `system_event` banner. | `HubWorkspaceClient.tsx`, `interveneAsManagerAction` | Sprint 4 |
| **19** | DLP False Pos | Brand website task requires legitimate `support@clientbrand.com` footer copy, or text mentions `₹50,000` / `2026-12-15` / `PRJ-1001`. | Aggressive regex corrupts business deliverables & dates. | Exempt ISO dates, `PRJ-`/`ESC-` codes, and currency literals in classifier; read curated brand copy from `work_tasks.brand_assets_meta` & `hub_dlp_whitelist`. | `Migration 2/4`, `client-hub-schemas.ts` | Sprint 3 / 6 |
| **20** | Media | iOS Safari `MediaRecorder` lacks WebM Opus; `AudioContext.decodeAudioData()` spikes RAM on long audio. | Silent recording crash or blank playback on iPhones. | Prioritize `audio/mp4;codecs=mp4a.40.2` / `audio/mp4`; generate 64-bar waveform strictly via capture-time `AnalyserNode` (zero `decodeAudioData()`). | `voice-recorder.ts` | Sprint 5 |
| **21** | Media | Chrome/Edge emits WebM voice notes with missing duration header (`Infinity:NaN` timer). | Seek scrubber broken and timeline duration unreadable. | Capture `performance.now()` duration + patch WebM header via `fix-webm-duration` prior to upload + persist authoritative `duration_ms` in Postgres. | `voice-recorder.ts`, `Migration 3` | Sprint 5 |
| **22** | UX / Mobile | Screen locks, incoming phone call, or tab closes mid-voice-recording. | 90-second voice explanation lost completely. | Flush `1s` chunks to IndexedDB (`marca-hub-drafts`); hook `visibilitychange` & `track.onended` to save playable **`"Unsent Voice Draft"`** across reloads. | `voiceDraftStorage.ts`, `voice-recorder.ts` | Sprint 5 |
| **23** | Cost / Perf | User holds mic recording for 15 minutes trying to upload 18 MB uncompressed audio. | Exhausts 1 GB Storage & fails upload limit. | Client warns (`#ea002a` pulse) at `110s` (`10s` left), auto-stops at `120s`, compresses at `24–48 kbps`, rejects `> 2.5 MiB` pre-upload & at bucket/RLS limit. | `voice-recorder.ts`, `Migration 4/5` | Sprint 5 |
| **24** | Quota | Free Tier voice bucket hits `800 MiB` (`1 GB` ceiling), or simultaneous uploads race past limit. | Entire Workspace crashes or exceeds Supabase Storage limit. | Advisory lock `pg_advisory_xact_lock` in `reserve_hub_media_slot()` sweeps `> 10m` stale slots, alerts Super Admin at `650 MiB`, returns `HTTP 413` at `800 MiB` while keeping text/Drive live. | `Migration 4` (`reserve_hub_media_slot`) | Sprint 5 |
| **25** | Drive Embed | Private Google Drive link returns `403` / Safari blocks 3rd-party cookies inside iframe, or XSS `sandbox` breaks Drive scripts. | Unusable `"Google Drive: Sign-in"` dead-end modal. | Unfurl probe sets `is_restricted_hint = true` (`Drive Link · Permission Sign-In Required`); modal mounts `<iframe>` **without `sandbox`** + persistent `Open in Google Drive ↗` CTA. | `/api/hub/drive/unfurl`, `GoogleDrivePreviewModal.tsx` | Sprint 5 |
| **26** | Drive Parser | User pastes Docs `/edit`, Sheets, Slides, `/open?id=`, `/folders/`, or link carrying `?resourcekey=...`. | Broken embed URLs or stripped folder access keys. | `parseGoogleDriveUrl` converts all 5 Google Drive/Docs/Sheets/Slides/Folder formats to clean `/preview`/`/embed`/`/embeddedfolderview` preserving `?resourcekey=`. | `client-hub-schemas.ts` (`parseGoogleDriveUrl`) | Sprint 5 |
| **27** | Concurrency | **TOCTOU Race:** Manager sends final message millisecond after Super Admin disables Hub or revokes seat. | Unauthorized write leaks after revocation timestamp. | `hub_messages_before_insert_guard` acquires `FOR SHARE` locks cleanly (`client_works` $\rightarrow$ `work_members`) and re-evaluates `can_write_hub_channel()` inside transaction. | `Migration 3` (`hub_messages_before_insert_guard`) | Sprint 1 |
| **28** | Reliability | Mobile 4G glitch causes user to double-tap Send button; duplicate voice/text messages posted. | Duplicate messages & double notification pings. | Client stamps UUIDv4 `client_nonce`; Postgres enforces `UNIQUE (channel_id, sender_id, client_nonce)`; Action returns existing message idempotently. | `Migration 3`, `client-hub-messaging.ts` | Sprint 4 |
| **29** | Compliance | User edits message after DLP audit or deletes complaint 3 days later to destroy evidence. | Legal & client dispute audit trail destroyed. | `REVOKE DELETE` at SQL; author edit/soft-delete locked after `15 mins` or whenever `dlp_flagged = true`; edits snapshot `OLD.body` to `hub_message_revisions`. | `Migration 3` (`hub_messages_before_update_guard`) | Sprint 1 / 4 |
| **30** | Privacy / Ops | Client submits formal complaint **specifically against their Project Manager**. | Targeted Manager views complaint, deletes alert, or retaliates. | `enforce_escalation_governance` trigger pins `manager_complaint` & `billing_dispute` to `target_scope = 'super_admin_only'`; RLS & SMTP return `0` rows/alerts to Manager. | `Migration 4/5`, `client-hub-escalations.ts` | Sprint 6 |
| **31** | Perf / Scale | 20 active project tabs open `postgres_changes` + typing presence across all channels. | Breaches 200 Free-Tier WebSocket limit & saturates 0.5 GB Nano RAM. | Zero `postgres_changes`, zero keystroke presence; max `2` Private Broadcast topics/tab (`hub:project:{id}` + active `hub:channel:{id}`), `LIMIT 50` keyset pagination. | `useHubRealtime.ts`, `Migration 3/5` | Sprint 4 |
| **32** | Ops / Backup | Low agency traffic over holiday week triggers Supabase Free Tier 7-day idle pause; zero automated backups. | Client Hub returns 503 outage Monday morning; zero recovery point. | `/api/hub/cron/keepalive-and-sweep` pings DB + sweeps stale media every `48h`; GitHub Action executes weekly encrypted `pg_dump` backup + restore drill runbook. | `keepalive-and-sweep/route.ts`, `.github/workflows/`, `runbooks/` | Sprint 7 |

---

---

## 9. Granular 8-Sprint Engineering Execution Roadmap (Sprint 0 – Sprint 7)

### Summary & Dependency Matrix

| Sprint | Sub-Branch | PR Title (Strictly Zero `feat`) | Dependencies | Edge Cases Covered |
|---|---|---|---|---|
| **Sprint 0** | `client-hub/sprint-0-security-partition-firewall` | `Client Hub Sprint 0: Security Baseline, Edge Partition Firewall & Positive Role Guards` | None *(runs first on `client-hub`)* | **EC #11** *(perimeter)*, **EC #12** |
| **Sprint 1** | `client-hub/sprint-1-core-schema-tasks-rls` | `Client Hub Sprint 1: Core Relational Schema, Safe Projections & RLS Engine` | Sprint 0 | **EC #2, #3, #5, #9, #10, #11, #15, #27, #29** |
| **Sprint 2** | `client-hub/sprint-2-identity-provisioning-killswitch` | `Client Hub Sprint 2: Client Identity Provisioning, SMTP Relay & Kill Switch` | Sprint 0, 1 | **EC #1, #2, #4, #6, #7, #8** |
| **Sprint 3** | `client-hub/sprint-3-admin-works-team-mydesk` | `Client Hub Sprint 3: Agency Works Governance, Squad Roster & Staff My Desk` | Sprint 0, 1, 2 | **EC #14** *(squad)*, **EC #15** *(UI)*, **EC #19** *(brand_assets_meta)* |
| **Sprint 4** | `client-hub/sprint-4-client-portal-hybrid-chat` | `Client Hub Sprint 4: Editorial Client Portal, Hybrid Channels & Private Realtime` | Sprint 1, 2, 3 | **EC #9** *(WS)*, **#13, #14, #18, #28, #29** *(UI)*, **#31** |
| **Sprint 5** | `client-hub/sprint-5-voice-notes-quota-drive-modal` | `Client Hub Sprint 5: Voice Notes, Storage Quota Lock & Google Drive Modal` | Sprint 0, 1, 4 | **EC #8** *(voice purge)*, **#17, #20, #21, #22, #23, #24, #25, #26** |
| **Sprint 6** | `client-hub/sprint-6-dlp-escalations-hub-inbox` | `Client Hub Sprint 6: Anti-Bypass DLP Pipeline, Escalation SLA Desk & Moderation Inbox` | Sprint 1, 3, 4, 5 | **EC #16, #19** *(whitelist)*, **#30** |
| **Sprint 7** | `client-hub/sprint-7-ops-e2e-cto-gate` | `Client Hub Sprint 7: Continuity Cron, Multi-Browser E2E Matrix & CTO Release Gate` | Sprint 0–6 | **EC #32** + Full E2E/Load QA across **EC #1–#32** |

---

### Sprint 0: Security Baseline, Edge Partition Firewall & Positive Role Guards
- **Sub-Branch:** `client-hub/sprint-0-security-partition-firewall`
- **PR Title:** `Client Hub Sprint 0: Security Baseline, Edge Partition Firewall & Positive Role Guards`
- **Target Files:**
  - *Create:* `supabase/migrations/20261202000001_client_hub_identity_and_crm_isolation.sql` *(Migration 1)*, `tests/auth/partition_firewall.test.ts`, `scripts/verify-hub-sprint-0.ts`
  - *Modify:* `src/app/lib/team-permissions-config.ts`, `src/types/crm.ts`, `src/proxy.ts`, `src/app/lib/auth-redirect.ts`, `next.config.ts`, `src/app/actions/{works,leads,leadInlineActions,leadActivityActions,schedulerActions,stageTransitionActions,batchLeads,team}.ts`, `src/app/api/sales-funnel/kpis/route.ts`, CRM pages & components referencing `!== 'viewer'`, and `tests/unit/phase-4-redesign-funnel-workspaces.test.ts` (L115, L121).
- **Engineering Tasks:**
  1. Execute Migration 1 (`profiles` role/domain constraint, `client_temp_password_expires_at`, `validate_client_isolation()`, `is_super_admin()`, `is_active_crm_staff()`, hardened `agency_settings`/`lead_sources`/`funnel_statuses`/`crm_team_directory`).
  2. Implement positive allowlists (`CRM_WRITE_ROLES`, `isCrmWriteRole()`, `isCrmReadRole()`) in `team-permissions-config.ts`; eliminate every negative `!== 'viewer'` guard across Server Actions & UI; remove `|| 'viewer'` defaults.
  3. Expand `src/proxy.ts` matcher (`['/admin', '/admin/:path*', '/hub', '/hub/:path*']`); enforce `app_metadata.account_domain` partition redirects; fail closed on missing `rawRole` and empty `allowed_tabs = []`; register exact `/admin` (`command_center`).
  4. Append route-scoped security headers (`microphone=(self)` + Drive `frame-src`) after global `/:path*` in `next.config.ts`.
- **Exit Gate:** `npm run test:boundaries`, `tests/auth/partition_firewall.test.ts`, `tests/auth/middleware_and_login.test.ts`, `tests/unit/phase-1..4`, `tests/database/rls_matrix.test.ts`, and `scripts/verify-hub-sprint-0.ts` pass 100% (`tsc --noEmit` 0 errors).

---

### Sprint 1: Core Relational Schema, Safe Projections, Channels & RLS Engine
- **Sub-Branch:** `client-hub/sprint-1-core-schema-tasks-rls`
- **PR Title:** `Client Hub Sprint 1: Core Relational Schema, Safe Projections & RLS Engine`
- **Target Files:**
  - *Create:* `supabase/migrations/20261202000002_client_hub_projects_safe_members_tasks.sql` *(Migration 2)*, `20261202000003_client_hub_channels_messages_threads.sql` *(Migration 3)*, `20261202000004_client_hub_dlp_escalations_quota_audit.sql` *(Migration 4)*, `20261202000005_client_hub_rls_realtime_storage_rpcs.sql` *(Migration 5)*
  - *Create:* `src/types/client-hub.ts`, `src/app/lib/client-hub-schemas.ts`, `tests/rls/hub-core-isolation.test.ts`, `tests/unit/hub-progress-and-schemas.test.ts`, `scripts/verify-hub-sprint-1.ts`
- **Engineering Tasks:**
  1. Deploy Migrations 2–5 atomically (including `hub_projects_safe` sync triggers, `work_members`, `work_tasks`, `hub_task_internal_notes`, `compute_client_work_progress()`, `hub_channels`, `hub_messages` TOCTOU `FOR SHARE` & single-level threading triggers, `hub_dlp_whitelist`/`hub_dlp_incidents`, `hub_escalations`, `reserve_hub_media_slot()`, `realtime.messages` RLS, `hub-media` Storage RLS, `hub_participant_directory()`, and `bootstrap_project_hub_channels()`).
  2. Author strict `src/types/client-hub.ts` (zero `any`) and shared pure validator module `src/app/lib/client-hub-schemas.ts` (DLP classifier, `parseGoogleDriveUrl`, `isSafeHttpUrl`, `verifyAudioMagicBytes`, all Zod schemas).
- **Exit Gate:** `tests/rls/client-works-isolation.test.ts` (CRM backward compat) + `tests/rls/hub-core-isolation.test.ts` (real Postgres RLS matrix across all 7 roles + expired freelancer + `#financials` `42501`) + `tests/unit/hub-progress-and-schemas.test.ts` + `scripts/verify-hub-sprint-1.ts` pass 100%.

---

### Sprint 2: Client Identity Lifecycle, Custom SMTP Relay & Kill Switch
- **Sub-Branch:** `client-hub/sprint-2-identity-provisioning-killswitch`
- **PR Title:** `Client Hub Sprint 2: Client Identity Provisioning, SMTP Relay & Kill Switch`
- **Target Files:**
  - *Create:* `src/app/lib/hub-email-relay.ts`, `src/app/actions/client-hub-admin.ts`, `src/app/hub/{layout.tsx,HubRootClientProvider.tsx,styles/hub-tokens.scss}`, `src/app/hub/login/{page.tsx,HubLoginForm.tsx,hub-login.module.scss}`, `src/app/hub/reset-password/page.tsx`, `src/app/hub/unavailable/page.tsx`, `src/app/hub/revoked/page.tsx`, `tests/auth/hub-provisioning-and-killswitch.test.ts`, `tests/unit/hub-email-relay.test.ts`, `scripts/verify-hub-sprint-2.ts`
  - *Modify:* `src/app/actions/auth.ts`, `src/app/actions/team.ts`, `src/app/api/auth/callback/route.ts`
- **Engineering Tasks:**
  1. Implement `toggleClientHubAction`, `provisionClientHubSeatAction` (two-phase Auth + compensating `deleteUser` rollback + `72h` expiry), `revokeHubMemberAction`, and `issueHubPasswordResetAction` in `src/app/actions/client-hub-admin.ts`.
  2. Build Custom SMTP adapter (`hub-email-relay.ts`) using masked aliases (`notifications@hub.marcaubi.com`, zero personal email leaks).
  3. Build `/hub/login` (reusing `auth-rate-limit.ts` + checking `client_temp_password_expires_at`), `/hub/reset-password`, `/hub/unavailable`, `/hub/revoked`, and `HubRootClientProvider.tsx` (`purgeHubClientCaches()` clearing `localStorage` & IndexedDB on eviction/logout).
  4. Harden `updateTeamUserRole` in `team.ts` to execute global `signOut` on any role downgrade while honoring `trg_protect_sole_admin`.
- **Exit Gate:** `tests/auth/hub-provisioning-and-killswitch.test.ts`, `tests/unit/hub-email-relay.test.ts`, `npm run test:boundaries`, and `scripts/verify-hub-sprint-2.ts` pass 100%.

---

### Sprint 3: Agency Works Governance (`/admin/works/[id]`, `/admin/team` & `/admin/my-desk`)
- **Sub-Branch:** `client-hub/sprint-3-admin-works-team-mydesk`
- **PR Title:** `Client Hub Sprint 3: Agency Works Governance, Squad Roster & Staff My Desk`
- **Target Files:**
  - *Create:* `src/app/actions/client-hub-tasks.ts`, `src/app/admin/(workspace)/works/[id]/components/{HubProvisioningDrawer.tsx,SquadRosterPanel.tsx,WorkTasksAccordion.tsx}` (+ `.module.scss`), `src/app/admin/my-desk/{layout.tsx,page.tsx,MyDeskClient.tsx,MyDesk.module.scss}`, `tests/actions/work-tasks-and-members.test.ts`, `tests/team/delivery-staff-provisioning.test.ts`, `scripts/verify-hub-sprint-3.ts`
  - *Modify:* `src/app/admin/(workspace)/works/[id]/{page.tsx,WorkDetailWorkspaceClient.tsx,WorkDetail.module.scss}`, `src/app/admin/(workspace)/team/components/*`
- **Engineering Tasks:**
  1. Implement `assignWorkMemberAction`, `upsertWorkTaskAction`, `updateMyDeskTaskStatusAction`, `clientRespondDeliverableAction`, and `addTaskInternalNoteAction` in `client-hub-tasks.ts`.
  2. Upgrade `/admin/works/[id]` with semantic Hub pill, 480px focus-trapped `HubProvisioningDrawer` (toggle `hub_enabled`, issue `client_primary`/`client_stakeholder` credentials, one-time temp password reveal, `dlp_client_mode`, Kill Switch), **`Open Hub Mirror`** toggle, `SquadRosterPanel`, and `WorkTasksAccordion`.
  3. Upgrade `/admin/team` provisioning to segregate Commercial Staff from Delivery Staff (`employee` / `freelancer` forced `allowed_tabs: []`, `feature_permissions: all-false`).
  4. Ship standalone isolated `/admin/my-desk` querying strictly `hub_projects_safe` & assigned `work_tasks` with zero CRM exposure.
- **Exit Gate:** `tests/actions/work-tasks-and-members.test.ts`, `tests/team/delivery-staff-provisioning.test.ts`, `npm run test:boundaries`, and `scripts/verify-hub-sprint-3.ts` pass 100%.

---

### Sprint 4: External Client Portal (`/hub/[projectCode]`) & Hybrid Real-Time Chat Core
- **Sub-Branch:** `client-hub/sprint-4-client-portal-hybrid-chat`
- **PR Title:** `Client Hub Sprint 4: Editorial Client Portal, Hybrid Channels & Private Realtime`
- **Target Files:**
  - *Create:* `src/app/actions/client-hub-messaging.ts`, `src/app/hub/page.tsx`, `src/app/hub/[projectCode]/{page.tsx,HubWorkspaceClient.tsx,HubWorkspace.module.scss}`, `src/app/hub/[projectCode]/components/{HubLeftRail.tsx,HubMessageFeed.tsx,HubMessageItem.tsx,HubRightDrawer.tsx,HubMilestonesView.tsx}` (+ `.module.scss`), `src/app/hub/lib/useHubRealtime.ts`, `tests/actions/hub-chat-and-threads.test.ts`, `tests/rls/hub-realtime-and-channels.test.ts`, `scripts/verify-hub-sprint-4.ts`
- **Engineering Tasks:**
  1. Implement `sendHubMessageAction` (`client_nonce` idempotency, single-level threads, quoted replies), `editOrSoftDeleteHubMessageAction` (`15m` edit lock, `dlp_flagged` lock, immutable revisions), `toggleReactionAction`, `reclassifyChannelAction` (Super Admin ONLY), `createMonitoredDirectThreadAction`, and `interveneAsManagerAction`.
  2. Build 3-pane Editorial Luxury `/hub/[projectCode]` workspace (`280px` Left Rail | fluid Stage | `380px` Right Drawer), responsive mobile/tablet drawers (`>= 44px` tap targets), non-dismissible `Monitored by Project Manager` header pill, and **`Approve Deliverable` / `Request Revision`** milestone drawer.
  3. Wire `useHubRealtime.ts` capped strictly at **2 Private Broadcast topics/tab** (`hub:project:{id}` + `hub:channel:{id}`), `LIMIT 50` cursor pagination (`get_hub_channel_feed`), and instant eviction on `access_revoked` / `channel_reclassified`.
- **Exit Gate:** `tests/rls/hub-realtime-and-channels.test.ts` (asserting `realtime.messages` denies Manager `#financials` WS join), `tests/actions/hub-chat-and-threads.test.ts`, and `scripts/verify-hub-sprint-4.ts` pass 100%.

---

### Sprint 5: Cross-Browser Voice Messaging, 800 MiB Quota Lock & Google Drive Modal
- **Sub-Branch:** `client-hub/sprint-5-voice-notes-quota-drive-modal`
- **PR Title:** `Client Hub Sprint 5: Voice Notes, Storage Quota Lock & Google Drive Modal`
- **Target Files:**
  - *Modify:* `package.json` (add `fix-webm-duration`), `src/app/actions/client-hub-messaging.ts`, `HubMessageFeed.tsx`, `HubMessageItem.tsx`, `HubRootClientProvider.tsx`
  - *Create:* `src/types/fix-webm-duration.d.ts`, `src/app/api/hub/media/{upload-url,signed-url}/route.ts`, `src/app/api/hub/drive/unfurl/route.ts`, `src/app/hub/lib/{voice-recorder.ts,voiceDraftStorage.ts}`, `src/app/hub/[projectCode]/components/{VoiceRecorderComposer.tsx,VoiceWaveformPlayer.tsx,GoogleDriveCard.tsx,GoogleDrivePreviewModal.tsx}` (+ `.module.scss`), `tests/unit/{hub-drive-parser,hub-media-security}.test.ts`, `tests/database/hub-storage-quota-lock.test.ts`, `scripts/verify-hub-sprint-5.ts`
- **Engineering Tasks:**
  1. Implement `voice-recorder.ts` (`audio/mp4` iOS-first $\rightarrow$ `audio/webm;codecs=opus` + `fix-webm-duration` $\rightarrow$ `audio/ogg`), capture-time 64-bar `AnalyserNode`, `110s` red pulse warning, `120s` / `2.5 MiB` cap, and `1s` IndexedDB chunk persistence (`voiceDraftStorage.ts` + `visibilitychange` & `track.onended`).
  2. Build `/api/hub/media/upload-url` & `signed-url` (`reserve_hub_media_slot()`, `650 MiB` warning / `800 MiB` `HTTP 413` lock, first-16-byte magic validation removing spoofed SVGs/HTMLs, `300s` signed playback with `nosniff` + `206` Range streaming + `1x/1.5x/2x` speeds).
  3. Build `/api/hub/drive/unfurl` (`3s` `redirect: 'manual'` probe catching `accounts.google.com` auth wall) and `GoogleDrivePreviewModal` (`UnifiedModal.module.scss`, zero `sandbox` attribute, `Open in Google Drive ↗`, `Copy Link`, `Discuss in Thread`, `403`/Safari fallback callout).
- **Exit Gate:** `tests/unit/hub-drive-parser.test.ts`, `tests/unit/hub-media-security.test.ts`, `tests/database/hub-storage-quota-lock.test.ts` (advisory lock concurrency burst test), and `scripts/verify-hub-sprint-5.ts` pass 100%.

---

### Sprint 6: Anti-Bypass DLP Pipeline, Escalation SLA Desk & `/admin/hub-inbox`
- **Sub-Branch:** `client-hub/sprint-6-dlp-escalations-hub-inbox`
- **PR Title:** `Client Hub Sprint 6: Anti-Bypass DLP Pipeline, Escalation SLA Desk & Moderation Inbox`
- **Target Files:**
  - *Create:* `src/app/actions/client-hub-escalations.ts`, `src/app/hub/[projectCode]/components/{HubComposerDlpBanner.tsx,HubEscalationModal.tsx,EscalationSlaCard.tsx}`, `src/app/admin/(workspace)/hub-inbox/{page.tsx,HubInboxClient.tsx,HubInbox.module.scss}`, `tests/unit/hub-dlp-classifier.test.ts`, `tests/rls/hub-dlp-and-escalation-isolation.test.ts`, `tests/actions/hub-escalations.test.ts`, `scripts/verify-hub-sprint-6.ts`
  - *Modify:* `src/app/actions/client-hub-messaging.ts`, `src/app/admin/components/layout/navigationConfig.tsx`, `WorkDetailWorkspaceClient.tsx`, `HubWorkspaceClient.tsx`
- **Engineering Tasks:**
  1. Wire 3-Layer DLP end-to-end: Layer 1 `HubComposerDlpBanner`, Layer 2 server `scanHubTextForDlp()` checking project `hub_dlp_whitelist` before commit (setting `dlp_flagged`, logging `hub_dlp_incidents`, emitting `dlp_alert`), Layer 3 DB trigger.
  2. Implement `createHubEscalationAction` (`ESC-1001+`, `+4h`/`+24h` SLA, `manager_complaint` / `billing_dispute` pinned to `super_admin_only` with zero Manager emails/notifications) & `updateEscalationStatusAction`.
  3. Ship `/admin/hub-inbox` moderation & SLA workspace (using authenticated SSR client so RLS cleanly isolates `super_admin_only` tickets into a Super-Admin-exclusive **Confidential Executive Escalations** section), adding **`Redact PII`**, **`Whitelist Brand Pattern`**, and **`Intervene as PM`** quick actions.
- **Exit Gate:** `tests/unit/hub-dlp-classifier.test.ts`, `tests/rls/hub-dlp-and-escalation-isolation.test.ts` (`0` rows to Manager on `manager_complaint`), `tests/actions/hub-escalations.test.ts`, and `scripts/verify-hub-sprint-6.ts` pass 100%.

---

### Sprint 7: Free-Tier Continuity Cron, Weekly Backup Ops, E2E Suite & CTO Gate
- **Sub-Branch:** `client-hub/sprint-7-ops-e2e-cto-gate`
- **PR Title:** `Client Hub Sprint 7: Continuity Cron, Multi-Browser E2E Matrix & CTO Release Gate`
- **Target Files:**
  - *Create:* `src/app/api/hub/cron/keepalive-and-sweep/route.ts`, `vercel.json` *(or `.github/workflows/hub-continuity-and-backup.yml`)*, `docs/client_hub/runbooks/supabase_free_tier_continuity_and_backup.md`, `docs/client_hub/cto_release_audit_report.md`, `tests/e2e/hub-{01..05}-*.spec.ts`, `tests/load/k6-hub-realtime-and-quota.js`, `scripts/{verify-hub-sprint-7.ts,verify-client-hub-release.ts}`
  - *Modify:* `docs/context/context.md` + dated register under `docs/context/`
- **Engineering Tasks:**
  1. Ship CRON-protected `/api/hub/cron/keepalive-and-sweep` (48h `hub_keepalive_ping()` + `sweep_stale_hub_media_reservations()` + `650 MiB` Super Admin alert) and GitHub Action weekly encrypted `pg_dump --format=custom`.
  2. Execute full multi-browser Playwright suite (`chromium`, `firefox`, `webkit`, `mobile-chrome`, `mobile-safari`) + `@axe-core/playwright` WCAG 2.1 AA + `320px/375px/768px/1280px/1440px` responsive overflow sweep + `k6` Realtime/quota stress test.
  3. Run Master Release Gate (`scripts/verify-client-hub-release.ts`) producing `docs/client_hub/cto_release_audit_report.md` (`APPROVAL-READY` + **R-35 Click-Through Smoke Test Evidence**) prior to opening the `OPEN` Release PR (`client-hub` $\rightarrow$ `redesign/inquiries-works-production-rebuild`).

---

## 10. Engineering Standards, Zero-Slop Guardrails & CTO Code-Review Checklist

Every Pull Request targeting `client-hub` MUST be rejected if any invariant below fails:
1. **Strict TypeScript (`tsc --noEmit -p tsconfig.typecheck.json`):** Zero errors, **zero `any` types**, zero `@ts-ignore`, zero unsafe `!` assertions on DB/network records.
2. **ESLint Zero Warnings (`npx eslint --max-warnings=0`):** Zero warnings, zero errors.
3. **Next.js 16 `'use server'` Boundary (`npm run test:boundaries`):** Files in `src/app/actions/*.ts` MUST export ONLY `async function`, `type`, or `interface`. All Zod schemas, normalizers, and constants live in `src/app/lib/`.
4. **Purposeful Engineering Comments & Zero AI-Slop:** Every Server Action, security helper, quota lock, and Realtime hook carries concise JSDoc explaining *business invariants*, *security/RLS boundaries*, and *compensating rollback logic*. Strictly zero decorative separators (`// ====`), echo comments (`// set loading`), or meta-narration.
5. **No Swallowed Errors & Positive Allowlists Only:** Always destructure and validate `{ error }` from Supabase DB/Auth/Storage calls; zero empty `catch {}` blocks; zero `role !== 'viewer'` negative authorization checks.
6. **React 19 & Editorial Luxury Discipline:** Eliminate fetch waterfalls (`Promise.all` + `React.cache()` + `<Suspense>`); strictly `#ffffff`/`#f5f5f3`/`#fbfbfa`/`#111111`/`#ea002a` palette (**zero `#2563eb`**), `tabular-nums`, `>= 44px` tap targets, Dart Sass `@use "sass:color"` (`0` warnings), WCAG AA contrast (`>= 4.5:1` text, `>= 3:1` UI borders).
7. **Mandatory 4-Block Senior CTO Delivery Gate (`scripts/verify-hub-sprint-X.ts`):**
   - **Block 1:** Deliverable File Presence & Server Action Boundary Scan.
   - **Block 2:** Static Anti-Slop, Positive Allowlist, `SET search_path`, & Design Token Scan.
   - **Block 3:** Automated Unit, Serialized PostgreSQL RLS Matrix & Playwright E2E/A11y Execution.
   - **Block 4:** Strict `typecheck`, `eslint --max-warnings=0`, Next.js `build` (`0` Sass warnings), plus recorded **R-35 Click-Through Smoke Test Evidence**.

---

## 11. Full Verification, RLS Security, Multi-Browser E2E & Ops Runbook

### 11.1 Automated Unit & Server Action Logic Suites (`npm run test:unit` / `tsx --test`)

| Test File | Sprint | Critical Engineering Assertions |
|---|---|---|
| `tests/auth/partition_firewall.test.ts` | Sprint 0 | `client_hub` $\rightarrow$ `/admin*` redirects `/hub`; `employee`/`freelancer` $\rightarrow$ `/admin/my-desk`; empty `allowed_tabs: []` & missing `rawRole` fail closed; `next.config.ts` mic/Drive rules strictly route-scoped; refactored Server Actions return `403`. |
| `tests/unit/hub-progress-and-schemas.test.ts` | Sprint 1 | `compute_client_work_progress()` weighted subtask vs milestone fallback parity; Zod rejection of invalid types/weights/schemes. |
| `tests/auth/hub-provisioning-and-killswitch.test.ts` | Sprint 2 | Two-phase Auth `deleteUser` compensation on DB error; `72h` temp password lockout; progressive rate limiter; `toggleClientHubAction(false)` global `signOut`; role downgrade global revocation + `trg_protect_sole_admin`. |
| `tests/unit/hub-email-relay.test.ts` | Sprint 2 | Custom SMTP via `notifications@hub.marcaubi.com`; zero staff email/phone leakage. |
| `tests/actions/work-tasks-and-members.test.ts` | Sprint 3 | Manager-only scoped squad changes; Contributor constrained to assigned task status; Client blocked from `hub_task_internal_notes`; `brand_assets_meta` validation. |
| `tests/team/delivery-staff-provisioning.test.ts` | Sprint 3 | `employee`/`freelancer` seats lock `allowed_tabs: []` & `can_view_financials: false`; `/admin/my-desk` exposes zero commercial data. |
| `tests/actions/hub-chat-and-threads.test.ts` | Sprint 4 | `client_nonce` idempotency; `15m` edit lock; `dlp_flagged` edit lock; cross-project DM `403`; single-level reply constraint; Deliverable approval/revision card trigger. |
| `tests/unit/hub-drive-parser.test.ts` | Sprint 5 | Normalizes Drive `/file/d/`, `/open?id=`, Docs, Sheets, Slides, `/folders/`, `?resourcekey=`; rejects XSS schemes & spoof domains. |
| `tests/unit/hub-media-security.test.ts` | Sprint 5 | Blocks SVG/HTML/JS disguised as audio; blocks filename PII (`call_me_98765.pdf`); asserts UUID path + `nosniff`. |
| `tests/unit/hub-dlp-classifier.test.ts` | Sprint 6 | Catches `>= 20` obfuscation vectors (`\u200B`, fullwidth, spaced digits, word-digits, `[at]`/`dot`, `wa.me/`, `t.me/`, `calendly.com/`); exempts `₹`, dates, `PRJ-`/`ESC-`, and `hub_dlp_whitelist`. |
| `tests/actions/hub-escalations.test.ts` | Sprint 6 | `ESC-1001+` SLA deadlines; full escalation state machine; `manager_complaint` & `billing_dispute` forced to `super_admin_only`. |

### 11.2 Serialized Real PostgreSQL RLS Matrix (`npm run test:rls` / `tsx --test --test-concurrency=1`)

| Target Resource / Assertion | Super Admin (`admin`) | Assigned Manager (`sales_manager`) | Unassigned Manager | Staff / Freelancer (Active vs Expired) | Client Primary (`client_primary`) | Client Stakeholder (`client_stakeholder`) |
|---|---|---|---|---|---|---|
| `public.client_works` (`contract_value`, `lead_id`, `notes`) | **ALLOW** (All) | Per CRM Perm | Per CRM Perm | **0 Rows / DENY** | **0 Rows / DENY** | **0 Rows / DENY** |
| `public.hub_projects_safe` | **ALLOW** (All) | Assigned Active | **0 Rows** | Assigned (`0` if expired) | Assigned (`hub_enabled = true`) | Assigned (`hub_enabled = true`) |
| `leads`, `agency_settings`, `lead_sources` | **ALLOW** | Per CRM Perm | Per CRM Perm | **0 Rows / DENY** | **0 Rows / DENY** | **0 Rows / DENY** |
| `#financials` & `realtime.messages` | **ALLOW** (R/W) | **0 Rows + `CHANNEL_ERROR`** | **0 Rows + `CHANNEL_ERROR`** | **0 Rows + `CHANNEL_ERROR`** | **ALLOW** (R/W) | **0 Rows** *(unless granted)* |
| `INSERT/UPDATE super_admin_client_only` | **ALLOW** | **SQLSTATE `42501`** | **SQLSTATE `42501`** | **SQLSTATE `42501`** | **SQLSTATE `42501`** | **SQLSTATE `42501`** |
| `#internal-ops` & `hub_task_internal_notes` | **ALLOW** | **ALLOW** (Assigned) | **0 Rows** | If Assigned | **0 Rows / DENY** | **0 Rows / DENY** |
| `direct_monitored` 1:1 Thread | **ALLOW** (Audit) | **ALLOW** (Audit + Intervene) | **0 Rows** | Own DM Only | Own DM Only | Own DM Only |
| `hub_dlp_incidents` & `hub_dlp_whitelist` | **ALLOW** | **ALLOW** (Non-Financial) | **0 Rows** | **0 Rows / DENY** | **0 Rows / DENY** | **0 Rows / DENY** |
| `hub_escalations` (`manager_complaint` vs std) | **ALLOW** (All) | Std Only (**0 Rows on `manager_complaint`**) | **0 Rows** | **0 Rows / DENY** | Own Project Tickets | Permitted Tickets |
| `DELETE` on Messages / Escalations / Audits | **REVOKE DENY** | **REVOKE DENY** | **REVOKE DENY** | **REVOKE DENY** | **REVOKE DENY** | **REVOKE DENY** |

> **Advisory Quota Lock Database Verification (`tests/database/hub-storage-quota-lock.test.ts`):** Executes concurrent `reserve_hub_media_slot()` calls under `pg_advisory_xact_lock`, verifying `650 MiB` (`681,574,400 B`) warning log emission, `> 10 min` stale reservation expiry sweep, and deterministic `HTTP 413` (`HUB_MEDIA_QUOTA_EXCEEDED`) block at `800 MiB` (`838,860,800 B`) with zero overshoot.

### 11.3 Multi-Browser Playwright E2E, Accessibility & Continuity Load Suites (`npm run test:e2e`)
Executed across all 5 `playwright.config.ts` targets (`chromium`, `firefox`, `webkit`, `mobile-chrome`, `mobile-safari`):
1. **`hub-01-provisioning-and-partition.spec.ts`:** Verifies Super Admin Hub opt-in bootstrap, 72h credential lifecycle, and `307` domain firewall blocking cross-portal URLs.
2. **`hub-02-channels-threads-realtime.spec.ts`:** Verifies Slack/Discord channel isolation, `LIMIT 50` cursor load, `client_nonce` retry safety, `Monitored by PM` header, `system_event` intervention, and single WebSocket `<= 2` topics check.
3. **`hub-03-voice-recorder-and-drive-modal.spec.ts`:** WebKit `audio/mp4` mock & Chromium `fix-webm-duration` duration repair (`!= Infinity/NaN`), `visibilitychange` `"Unsent Voice Draft"` IndexedDB recovery, `110s`/`120s` cap, `HTTP 413` quota lock keeping text/Drive active, and Drive `403` restricted modal (`no sandbox` + persistent `Open in Google Drive ↗`).
4. **`hub-04-dlp-and-escalations.spec.ts`:** Verifies `9\u200B8 7 6 5 4 3 2 1 0` Layer-1/2/3 redaction + edit lock + `hub-inbox` alert, AND verifies `manager_complaint` returns `0` rows/badges to targeted Manager while reaching Super Admin.
5. **`hub-05-killswitch-and-responsive.spec.ts`:** Verifies `< 1,500ms` Realtime `access_revoked` tab eviction + IndexedDB draft purge + zero horizontal overflow + `>= 44px` controls + zero critical/serious `@axe-core/playwright` violations across `320px`, `375px`, `768px`, `1280px`, and `1440px`.
6. **`tests/load/k6-hub-realtime-and-quota.js` & Continuity Runbook:** Verifies `< 250ms` Private Broadcast `p95`, `< 150ms` `LIMIT 50` feed `p95`, zero `800 MiB` race overshoot, active 48h `/api/hub/cron/keepalive-and-sweep`, and tested restore procedure for weekly encrypted `pg_dump` archives.

---

*End of Master Product Requirements & Production Engineering PRD (`PRD-MARCA-CLIENT-HUB-2026-V1`) — Prepared for Direct Engineering Execution on `client-hub` (Sprint 0 through Sprint 7).*
