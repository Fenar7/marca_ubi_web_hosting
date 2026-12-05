# Client Hub & Portal `v7.0` — Comprehensive Engineering & Design Handoff

> **Created:** `2026-12-05 15:24 IST` (`2026-12-05T15:24:13+05:30`)  
> **Primary Workspace:** `C:\Fenar\Marca Ubi\Web_Works\marca_ubi_web_hosting`  
> **Active Branch:** `client-hub-ux/turnkey-control-center`  
> **Base Branch:** `client-hub`  
> **Pull Request:** **PR #144** — strictly `OPEN` (NEVER auto-merge; human review only)  
> **Latest Commit:** `28c7c2d` (`Client Hub & Portal v7.0: Unified Warm Stone & Crimson System, Reduced Shell Gutter, Fixed Double-Hash & Milestone Bugs`)

---

## 1. Fresh-Chat Quickstart for Any AI Agent

1. **Verify Active Workspace First:**
   - All recent work (`d4d314a` → `f779eec` → `fec40a0` → `28c7c2d`) lives in `C:\Fenar\Marca Ubi\Web_Works\marca_ubi_web_hosting`.
   - Note: `F:\Fenar\Marca Ubi\Web_Works\marca_ubi_web_hosting` may lag behind `origin/client-hub-ux/turnkey-control-center`. Always verify `git rev-parse --abbrev-ref HEAD` and `git log -1 --oneline` in `C:\` before editing.
2. **Use Graphify Before Broad Grep:**
   - `graphify-out/graph.json` is up to date (`10,196` nodes, `18,613` edges as of `2026-12-05`). Run `graphify query "<question>"` before broad searches, and `graphify update .` after code edits.
3. **Mandatory Guardrails (`AGENTS.md`):**
   - **NEVER merge PR #144** or execute `git merge` into base branches.
   - **Git Authorship:** Always commit as `Fenar7 <86710532+Fenar7@users.noreply.github.com>`.
   - **PR Naming:** Never include `feat` / `feat:` / `feat/` in PR titles.
   - **No Unsolicited Execution:** Answer clarifying questions and wait for explicit `"proceed"` / `"do it"` before coding after presenting plans.

---

## 2. Git & Branch Lineage

Recent commits on `client-hub-ux/turnkey-control-center` (pushed to `origin`):
- `28c7c2d` — **Client Hub & Portal `v7.0`**: Unified Warm Stone & Crimson System, Reduced Shell Gutter, Fixed Double-Hash & Milestone Bugs (`33 files changed`)
- `fec40a0` — **Client Hub & Portal `v6.0`**: Xorba + Conceptzilla Light Workspace, KPI Sparklines, 10-Bar Meters & Grouped Cards
- `f779eec` — **Design System `v2.0`**: Slack Message Stream, Unified Multi-Line Composer & Responsive Overflow Lock (`scrollW === innerW` at `1440px` & `375px`)
- `d4d314a` — **V4 Flagship Redesign**: Dedicated `/admin/client-hub/[workId]` 2-Column Console
- `8be66b5` — **V3 Visual Redesign**: Telemetry KPI strip & grid

---

## 3. Product & System Architecture

Marca Ubi Enterprise Client Hub is a dual-surface client collaboration & agency oversight platform backed by Supabase (PostgreSQL + RLS + RPCs) and Next.js App Router (React 19, TypeScript, SCSS Modules):

### A. Internal Agency Control Center (`/admin/client-hub/*`)
- **`/admin/client-hub`** (`ClientHubShell.tsx`, `ProjectHubsTab.tsx`, `LiveChatMirrorTab.tsx`, `SlaEscalationsTab.tsx`, `DlpComplianceTab.tsx`, `AuditLogTab.tsx`):
  - Portfolio-wide oversight across all active client portals.
  - **Provisioning (`ClientHubGuidedWizardModal`)** & **Seat Management (`AddClientUserModal`)**: Admin provisions portals and sets client passwords directly (zero SMTP/email dependency).
  - **DLP & Compliance**: Regex/pattern whitelisting + `hard_redact` vs `flag_only` enforcement across client-facing channels.
  - **SLA Escalations**: Open breach queue, severity tracking, and resolution workflows.
  - **Audit Trail**: Immutable event log (`hub_enabled`, `dlp_*`, `seat_*`, `escalation_*`, `signoff_*`).
- **`/admin/client-hub/[workId]`** (`ClientHubDetailClient.tsx`):
  - Dedicated per-project command console with flush left channel/identity rail + top underline workspace tabs (`Overview`, `Users & Passwords`, `Milestones & Sign-Offs`, `Escalations & DLP`, `Audit Trail`, `Live Chat`) + Kill Switch (`hub_enabled` toggle).

### B. External Client Portal (`/hub/*`)
- **`/hub/login`**: Client credential login (`client_primary` and `client_stakeholder` seats).
- **`/hub`** (`src/app/hub/page.tsx`): Auto-redirects if user has 1 active project; otherwise renders the project workspace switcher backed by `hub_projects_safe` (RLS-enforced).
- **`/hub/[projectCode]`** (`HubWorkspaceClient.tsx`, `HubLeftRail.tsx`, `HubMessageFeed.tsx`, `HubMessageItem.tsx`, `HubRightDrawer.tsx`, `HubMilestonesView.tsx`):
  - Slack-style real-time channel messaging (`#general`, `#development`, `#design`, `#financials`, plus agency-only `#internal-ops`), threaded replies drawer, voice notes, Google Drive link previews, deliverable sign-offs (`clientRespondDeliverableAction`), and SLA escalations.

---

## 4. `v7.0` Design System & Structural Decisions (Lessons Learned)

Several prior iterations were rejected by the user for looking disconnected, monochrome, or AI-boilerplate. **Do NOT reintroduce any of the rejected patterns below:**

1. **Rejected Patterns (Never Reintroduce):**
   - Floating dark `#181920` rail boxes inside a white admin shell.
   - Generic `#5B46F6` indigo/purple accents clashing with Marca Ubi's crimson shell and modals.
   - Solid `#111111` black active filter pills (`All Events`, `filterBtnActive`).
   - Colored `2px` top-border KPI cards.
   - Duplicate 5-item navigation in both the left rail and top underline tab bar.
   - Flat horizontal straight-line sparklines (`max === min` rendering `______`).
   - Double hash labels (`# #general` when an icon badge `#` sits beside `#general`).
   - Purple `"Completed"` milestone pills or tall empty milestone boxes.

2. **Canonical `v7.0` Token System (`src/app/hub/styles/hub-tokens.scss`):**
   - Scoped to `[data-hub-root='true'], [data-client-hub-workspace='true']` (leaves the rest of `/admin` CRM untouched).
   - **Neutral Surfaces:** `--ch-canvas: #F6F6F4`, `--ch-rail-bg: #F6F6F4`, `--ch-surface: #FFFFFF`, `--ch-surface-subtle: #F7F7F5`, `--ch-surface-hover: #F1F1EE`, `--ch-border: #E6E6E1`, `--ch-border-strong: #D4D4CE`.
   - **Single Brand Accent:** `--ch-accent: #EA002A` (`--ch-accent-hover: #C40023`, `--ch-accent-soft: #FFF1F2`, `--ch-accent-border: #FECDD3`).
   - **Strict Semantic Status Pills:**
     - `Completed / LIVE`: Emerald (`#047857` text, `#ECFDF5` bg, `#A7F3D0` border)
     - `In Progress / Development`: Sky (`#0369A1` text, `#F0F9FF` bg, `#BAE6FD` border)
     - `Pending / Flag Only`: Amber (`#B45309` text, `#FFFBEB` bg, `#FDE68A` border)
     - `Breach / Hard Redact / Kill Switch`: Crimson (`#B91C1C` text, `#FEF2F2` bg, `#FECACA` border)

3. **Global Shell & Component Continuity:**
   - **Global Admin Gutter (`src/app/admin/components/layout/admin-shell.module.scss`):** `.contentContainer` uses `max-width: none; padding: 16px var(--admin-content-gutter, 16px) 32px;` (mobile `12px 12px 24px`) so `.workspace` / `.pageShell` sit flush without double horizontal gutters.
   - **Connected 4-Column KPI Strip:** Used on both `/admin/client-hub` (`ClientHubShell.tsx` with non-flat `KpiSparkline`) and `/admin/client-hub/[workId]` (`ClientHubDetailClient.tsx`).
   - **10-Bar Discrete Progress Meter:** Consistent across `ProjectHubsTab`, `ClientHubDetailClient`, `/hub` index cards, and `HubLeftRail`.

---

## 5. Modified Files in `v7.0` (`28c7c2d`)

- **Global Shell & Tokens:**
  - `src/app/admin/components/layout/admin-shell.module.scss`
  - `src/app/hub/styles/hub-tokens.scss`
- **Admin Client Hub Index & Tabs:**
  - `src/app/admin/(workspace)/client-hub/ClientHubShell.tsx` & `ClientHub.module.scss`
  - `src/app/admin/(workspace)/client-hub/components/ProjectHubsTab.tsx` & `.module.scss`
  - `src/app/admin/(workspace)/client-hub/components/AuditLogTab.tsx` & `.module.scss`
  - `src/app/admin/(workspace)/client-hub/components/DlpComplianceTab.tsx` & `.module.scss`
  - `src/app/admin/(workspace)/client-hub/components/SlaEscalationsTab.tsx` & `.module.scss`
  - `src/app/admin/(workspace)/client-hub/components/LiveChatMirrorTab.tsx` & `.module.scss`
- **Admin Detail Console & Modals:**
  - `src/app/admin/(workspace)/client-hub/[workId]/ClientHubDetailClient.tsx` & `.module.scss`
  - `src/app/admin/components/client-hub/AddClientUserModal.module.scss`
  - `src/app/admin/components/client-hub/ClientHubGuidedWizardModal.module.scss`
- **External Client Portal (`/hub` & `/hub/[projectCode]`):**
  - `src/app/hub/page.tsx` & `src/app/hub/hub-index.module.scss`
  - `src/app/hub/[projectCode]/HubWorkspaceClient.tsx` & `HubWorkspace.module.scss`
  - `src/app/hub/[projectCode]/components/HubLeftRail.tsx` & `.module.scss`
  - `src/app/hub/[projectCode]/components/HubMilestonesView.tsx` & `.module.scss`
  - `src/app/hub/[projectCode]/components/HubMessageItem.module.scss`
  - `src/app/hub/[projectCode]/components/HubMessageFeed.module.scss`
  - `src/app/hub/[projectCode]/components/HubRightDrawer.module.scss`
- **Planning & Context Docs:**
  - `docs/client_hub/client_hub_design_system_v2.md`
  - `docs/client_hub/ux_v5_slack_clickup_responsive_plan.md`
  - `docs/client_hub/ux_v6_xorba_conceptzilla_redesign_plan.md`

---

## 6. Verification State & Pending Work

- **Verified after `28c7c2d`:**
  - `npx tsc --noEmit`: passed (`0` errors).
  - `npx eslint "src/app/admin/(workspace)/client-hub/" "src/app/hub/"`: passed (`0` errors).
  - `graphify update .`: passed (`10,196` nodes, `18,613` edges).
  - `git push origin client-hub-ux/turnkey-control-center`: pushed `28c7c2d` to PR #144.
- **Intentionally Deferred (per user instruction on `2026-12-05`):**
  - Full `npm run build`, live Playwright visual screenshot re-capture of `v7.0`, and final CTO PR Audit Gate on PR #144 before human review/merge on GitHub.
