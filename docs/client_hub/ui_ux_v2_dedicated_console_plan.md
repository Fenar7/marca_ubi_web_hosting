# Marca Ubi Client Hub — Full-Fledged UI/UX V2 Redesign Plan (Dedicated Console & Theme Alignment)

**Status:** Audit & Architecture Complete — Awaiting User Approval (`proceed` to implement)
**Design Read:** `Marca Ubi Commercial Desk — Swiss Luxury Editorial Light Workspace (dial ENERGY 1 / RHYTHM 2 / MOTION 2)`

---

## 1. Exact Mistakes Found in Current UI/UX (Verified Against Screenshots & Flagship CRM Pages)

1. **Massive Empty Side Gutters on `/admin/client-hub` (`ClientHub.module.scss:1-10`)**:
   - `AdminWorkspaceShell` (`admin-shell.module.scss:38-54`) already constrains every CRM page to `max-width: 1720px` with `padding: 24px 28px 48px`.
   - Flagship pages (`Team`, `Works`, `Leads`) sit flush (`width: 100%; min-width: 0;` — zero inner `max-width` or padding).
   - `ClientHub.module.scss` wrapped `.workspace` in `max-width: 1360px; margin: 0 auto; padding: 28px 24px 64px; background-color: #f5f5f3;`, double-centering the page, creating ~180px dead gutters on each side, and fighting the `#f6f6f4` shell background.

2. **`HubProvisioningDrawer` Clipped Under Sticky `AdminHeader` (`HubProvisioningDrawer.module.scss:4`)**:
   - `AdminHeader.module.scss:4` uses `z-index: 100` and `AdminSidebar.module.scss:19` uses `z-index: 120`.
   - `HubProvisioningDrawer.module.scss:4` `.backdrop` used **`z-index: 90`**, causing the 56px sticky header to paint on top of the drawer and slice off its title and Close (`X`) button (`tokens.scss` defines `--admin-z-drawer: 200`, `MemberGovernanceDrawer` uses `1050`).

3. **`Client Primary` `#financials` Checkbox Unchecked Bug (`HubProvisioningDrawer.tsx:119, 544-563`)**:
   - `memberRole` defaulted to `'client_primary'`, yet `canAccessFinancials` initialized to `useState(false)` and was not locked/synced to `true` in the creation form.

4. **Visual & Brand Drift vs Flagship CRM Pages (`Team`, `Works`, `Leads`)**:
   - **Tabs**: Used heavy black pill buttons (`.tabBtnActive { background-color: #111111 }`) instead of Marca Ubi's canonical underline tabs (`CategoryUnderlineTabs`: `#ffffff` `.directorySurface` with `2px solid #ea002a` bottom underline).
   - **KPI Strip**: Used a flat monospace 4-cell box instead of the canonical **4-Card Editorial KPI Ribbon** (`WorksKpiRibbon` / `Team` `.summaryStrip`).
   - **Typography**: Used an uppercase monospace `.eyebrow` + bold `700` heading instead of `Team`/`Works`/`Leads` `font-weight: 500`, `letter-spacing: -0.025em/-0.035em`, `var(--font-graphik)` root font.
   - **Row Density**: Every table row jammed 3 stacked `44px` buttons (`Manage Seats`, `Live Chat`, `Open Portal ↗`) + a `44px` Hub toggle.
   - **Missing Dedicated Management Console**: Cramming Governance, Kill Switch, DLP Policy, Seat Provisioning, Password Reset, Permissions, and Audit into a 480px slide-over drawer instead of a dedicated full-page console like `/admin/team/[id]`.

---

## 2. Full-Fledged Redesign Architecture

### Part A — Full-Width, Theme-Aligned `/admin/client-hub` Index
- **Edge-to-Edge Container**: Remove `max-width: 1360px`, `margin: 0 auto`, inner `padding`, and `#f5f5f3` background from `.workspace` in `ClientHub.module.scss` so it sits 100% flush inside `AdminWorkspaceShell` (`1720px` max-width), matching `Team`, `Works`, and `Leads`.
- **Canonical Header & 4-Card Editorial KPI Ribbon**:
  - Clean header (`font-weight: 500`, no monospace eyebrow spam) + 1 primary CTA (`Provision New Hub` / `Launch Guided Setup`, `#ea002a`, `44px`).
  - 4 separate `#ffffff` KPI cards (`1px solid #e7e7e4`, `12px` radius, `16px` gap, `tabular-nums`, `1.5px` line icons): `Active Hubs`, `Provisioned Seats`, `Unread Client Threads`, `Governance Queue` (`#ea002a` accent + `#fff9fa` tint when `> 0`).
- **Swiss Editorial Underline Tab Bar**:
  - `2px solid #ea002a` active bottom underline inside `#ffffff` `.directorySurface` (`border-bottom: 1px solid #e7e7e4`), `44px` min-height, `tabular-nums` count pills, full WAI-ARIA `ArrowLeft`/`ArrowRight`/`Home`/`End` keyboard nav.
- **Clean Scannable Project Rows (`ProjectHubsTab.tsx`)**:
  - **5 crisp columns**: `Project` (`PRJ-XXXX` + client/company linking to `/admin/client-hub/[workId]`), `Stage & Progress` (bar + `tabular-nums`), `Hub & DLP` (status dot + DLP chip), `Seats & Signals` (`N client · M staff` + `esc / DLP / unread`), and **1 Primary Action** (`Manage Hub` -> `/admin/client-hub/[workId]`) + **1 `44x44px` Overflow Menu** (`z-index: 300`: `Open Live Chat`, `Open Client Portal ↗`, `Enable / Disable Hub` with Kill Switch modal).

### Part B — Dedicated Full-Page Client Hub Management Console (`/admin/client-hub/[workId]`)
Modeled after `/admin/team/[id]` and `/admin/works/[id]` — giving every management workflow spacious, dedicated real estate:
- **Route**: `src/app/admin/(workspace)/client-hub/[workId]/page.tsx` (`ClientHubDetailClient.tsx`, `loading.tsx`, `not-found.tsx`, `error.tsx`), syncing entity label to `AdminBreadcrumbs` via `admin-breadcrumb-label-update`.
- **Top Bar & Hero Masthead**: `← All Client Hubs` on left; Hub status pill, `View in Works`, `Open Portal ↗`, and primary `+ Add Client User` (`#ea002a`) on right.
- **5 Structured Console Sub-Tabs (`?section=overview|users|chat|milestones|governance`)**:
  1. **Overview & Governance (`7:5` / `2:1` Asymmetric Grid)**:
     - Left: **Portal Activation & Kill Switch** card + **DLP Enforcement & Team Name Visibility** policy card (`hard_redact` vs `flag_and_alert`, `can_see_full_team_names`).
     - Right: **Portal URL & Quick Launch** card (`/hub/[projectCode]`, copy URL, `Open Portal ↗`) + **Project Snapshot** card.
  2. **Client Users & Passwords (Dedicated User Management View)**:
     - Full-width **Client Seat Roster Table** (not a cramped drawer!): Client User (`alias`, `email`), inline `Seat Role` select, inline `#financials` & `SLA escalations` toggles (locked `true` for `client_primary`), `Status` (`active` / `revoked` + `revoked_at`), and per-row actions (`Save`, `Set New Password`, `Revoke / Reactivate`).
     - **`+ Add Client User`** opens a clean `UnifiedModal` (`z-index: 1000`, `max-width: 560px`) with `client_primary` permissions synced & locked to `true`, password input + `Generate` + `Reveal/Hide`, transitioning straight to **`HubInviteCard`** (`z-index` clean, manual copyable bundle).
     - Persistent **`HubInviteCard`** callout whenever a user is added or password is reset.
  3. **Live Channels & Chat**: Project-scoped `260px` channel rail + `HubMessageFeed` + `HubRightDrawer` + `Intervene as Manager`.
  4. **Milestones & Deliverables**: Client-visible progress, milestone breakdown, and client sign-off statuses (`client_approval`, `revision_requested`, `client_approved`).
  5. **Escalations, DLP & Audit Trail**: Project-scoped `SlaEscalationsTab`, `DlpComplianceTab` (triage + whitelist), and `AuditLogTab`.

### Part C — Z-Index Contract & `HubProvisioningDrawer` / `Works` Integration
- Fix `HubProvisioningDrawer.module.scss` `.backdrop` `z-index: 90` -> `var(--admin-z-drawer, 200)` (`> AdminHeader` `100` & `> AdminSidebar` `120`), and fix `canAccessFinancials` default/lock for `client_primary`.
- On `/admin/works/[id]` and `/admin/works`, route `Manage Hub` to `/admin/client-hub/[workId]` cleanly alongside quick portal/chat links.
- Replace `ClientHubGuidedWizardModal` with a clean `UnifiedModal` (`z-index: 1000`) **`Provision New Hub`** quick-setup modal (`1. Select Project & Policy` -> `2. First Client Seat & Invite Card` -> `Open Console`).
