# Marca Ubi Client Hub — Full Turnkey UX Audit & Master Redesign Plan

**Status:** Comprehensive Audit & Architecture Complete — Awaiting User Approval (`proceed` to implement)
**Design Read:** `Internal Agency Client Portal Control Center & Client Hub Surfaces — Swiss Luxury Editorial (Marca Ubi), Dial: ENERGY 1 / RHYTHM 2 / MOTION 1`
**Audited & Planned By:** Multi-Agent Team (Backend & Schema Capability Auditor, Turnkey Flows & Notification Architect, Full-Stack UI/UX & Architecture Planner, Admin UX & Client Portal Auditors)

---

## 1. Executive Summary — Why Features Are Invisible Today

The Client Hub backend (`client-hub-admin.ts`, `client-hub-escalations.ts`, `client-hub-messaging.ts`, `client-hub-tasks.ts`, `supabase/migrations/20261202000001..05`) already contains a full enterprise portal engine. However, **almost none of it is discoverable or manageable from a unified UI**:

1. **Sidebar Misdirection (`navigationConfig.tsx:100-111`)**: `"Hub inbox"` (`/admin/hub-inbox`) shares `key: "works"` with `"Client works"` (duplicate React key + RBAC leak to `viewer`/`sales_executive` even though `/admin/hub-inbox` blocks them), has no live badge, and has no quick-search target.
2. **Empty-Wall `/admin/hub-inbox` (`HubInboxClient.tsx:239-266`)**: Shows only 3 reactive moderation queues (`0` / `0` / `0`). Even though `hub-inbox/page.tsx` queries `hub_projects_safe`, it ignores `projects` unless an active escalation or DLP incident exists—giving admins **zero** project list, **zero** seat/password management, and **zero** way to open any client's chat.
3. **Buried Controls on `/admin/works/[id]` (`WorkDetailWorkspaceClient.tsx:589-610`)**: `Client Hub Controls` is a small header button; `Open Hub Mirror` only toggles a 1-line text summary; there is **no link** anywhere in `/admin/works/[id]` to `/hub/[projectCode]`; external Google Drive is confusingly named `"Deliverables Hub"`.
4. **Missing Turnkey Facilities**: No Global Notification Bell in `/admin` top header; no Guided 4-Step Client Hub Setup Wizard; no Copyable Client Invite Card for manual credential handoff; no admin-set password input (currently auto-generates 72h temp passwords & attempts SMTP); no post-creation Seat Permission Editor or Seat Reactivation; no Activity & Audit Log UI; no DLP Whitelist Manager; and no Client Welcome Banner on `/hub`.
5. **Critical Backend Bugs Found During Audit**:
   - `hub_audit_logs.insert` in `client-hub-admin.ts` (`:283,519,640,786`) and `client-hub-tasks.ts` (`:206,370,421,535,657`) inserts `{ action: '...' }` instead of `{ event_type: '...' }` with invalid enum strings, failing silently against the DB `CHECK` constraint.
   - `can_see_full_team_names` does not exist on `client_works` / `hub_projects_safe` yet.
   - `unread_count` is hardcoded to `0` everywhere; `hub_channel_members` read/unread tracking has no Server Action or RPC yet.

---

## 2. Backend & Database Extensions Required (Turnkey Foundation)

### A. New Migration (`supabase/migrations/20261203000001_client_hub_ux_turnkey_extensions.sql`)
1. **Team Name Visibility Policy**:
   - Add `can_see_full_team_names BOOLEAN NOT NULL DEFAULT false` to `public.client_works` and `public.hub_projects_safe` (update `sync_hub_projects_safe()` & `guard_client_works_hub_toggle()`).
   - Update `public.hub_participant_directory(p_work_id)` so internal staff return `p.full_name` when `cw.can_see_full_team_names = true`, otherwise `wm.public_display_alias`.
2. **Audit Log Constraint Alignment**:
   - Extend `hub_audit_logs.event_type` `CHECK` constraint to cleanly cover `hub_enabled`, `hub_disabled`, `kill_switch_triggered`, `client_seat_provisioned`, `seat_permissions_updated`, `seat_reactivated`, `member_revoked`, `member_enrolled`, `password_reset_dispatched`, `dlp_redacted`, `dlp_pattern_whitelisted`, `dlp_pattern_removed`, `pm_dm_intervened`, `escalation_created`, `escalation_updated`, `escalation_resolved`, `deliverable_approved`, `revision_requested`, `task_created`, `task_updated`.
3. **Unread Client Message & Admin Bell RPC**:
   - Add `get_admin_hub_notification_counts(p_user_id UUID)` (`SECURITY DEFINER` respecting `admin` vs `sales_manager` scope) returning `{ unread_client_messages, open_escalations, unreviewed_dlp }` using `hub_channel_members.last_read_at`.

### B. Server Actions & Schema Fixes
1. **Fix `hub_audit_logs` inserts** in `src/app/actions/client-hub-admin.ts` and `src/app/actions/client-hub-tasks.ts` (`event_type` column + valid enum values), and add `hub_audit_logs` entries in `redactDlpMessageAction` & `whitelistDlpPatternAction` (`client-hub-escalations.ts`).
2. **Extend `src/app/actions/client-hub-admin.ts`**:
   - `toggleClientHubAction`: accept optional `canSeeFullTeamNames?: boolean` + `revalidatePath('/admin/client-hub')`.
   - `provisionClientHubSeatAction` & `issueHubPasswordResetAction`: accept an **admin-specified password** directly (with optional "Generate" helper in UI, **zero SMTP dependency** and no forced 72h TTL/self-service email reset) and return `inviteCredentials: { email, password, hubLoginUrl, projectCode }` for one-click copyable manual handoff via `HubInviteCard`.
   - **New** `updateClientSeatPermissionsAction({ workId, memberId, memberRole, canAccessFinancials, canFileEscalations, publicDisplayAlias })` (respecting `client_primary` invariant + logging `hub_audit_logs` + broadcasting `project_updated`).
   - **New** `reactivateHubMemberAction({ workId, memberId })` (clears `revoked_at`/`revoked_by`, sets `status = 'active'`, logs `hub_audit_logs` + `team_audit_logs`).
   - **New** `getHubAuditTimelineAction({ workId?, eventTypes?, scope?, cursorCreatedAt?, limit? })`.
3. **New `src/app/actions/client-hub-control-center.ts`** (`"use server"`, async functions only; schemas in `src/app/lib/client-hub-schemas.ts`):
   - `loadControlCenterTabDataAction`, `loadProjectChatSnapshotAction`, `loadProjectMembersForProvisioningAction`, `removeDlpWhitelistPatternAction`, `markHubChannelReadAction`.
4. **New `src/app/actions/admin-notifications.ts`**:
   - `getAdminHubNotificationsSummaryAction()` & `getAdminHubNotificationsFeedAction()` for the `/admin` Top Header Bell.

---

## 3. Turnkey Admin Facilities & Navigation Architecture

### A. Sidebar & Top Header Global Notification Bell
1. **Sidebar (`src/app/admin/components/layout/navigationConfig.tsx`)**:
   - Upgrade `"Hub inbox"` -> **`Client Hub`** (`/admin/client-hub`), unique `key: "client_hub"` (fixes duplicate `"works"` key and RBAC leak; scoped to `admin` & `sales_manager`).
   - `/admin/hub-inbox/page.tsx` permanently redirects to `/admin/client-hub?tab=escalations` so all existing links/bookmarks work.
   - Wire live `getBadge` (`openEscalations + unreviewedDlp + unreadClientMessages`) and add `"Client Hub"` to `QUICK_SEARCH_TARGETS`.
2. **Global Notification Bell (`AdminHeader.tsx` + `AdminNotificationBell.tsx`)**:
   - Mounted in `.toolbarRight` immediately left of `.searchPill` (`44x44px` hit target, `#ea002a` badge when `> 0`).
   - **Filter tabs**: `All` | `Client Messages` | `SLA Escalations` | `DLP` (Super Admin only for `super_admin_only` escalations & DLP).
   - **Live updates**: Initial count hydrated in `AdminWorkspaceLayout`, lazy feed on popover open, live Supabase Realtime updates + visibility-aware 60s refresh.
   - **Deep links**: Clicking a client message jumps to `/admin/client-hub?tab=chat&workId=...&channelId=...`; clicking an escalation or DLP item jumps to `?tab=escalations` or `?tab=dlp`.

### B. Unified 5-Tab `/admin/client-hub` Control Center
**Visual Contract (`DESIGN.md`):** `#f5f5f3` canvas, `#ffffff` primary surfaces (`1px solid #e4e4e0`, `12px` radius, zero nested bordered cards), `#111111` / `#454542` ink (WCAG AA/AAA), `#ea002a` Marca Ubi Red accent, Circular XX headings + `tabular-nums`, Graphik body, `44px` minimum touch targets, zero em dashes (`—`).

- **Top Header Rail**: Title `Client Hub` + inline snapshot metrics (`Active Hubs`, `Provisioned Seats`, `Unread Threads`, `Open Escalations / DLP`) + **`Launch Guided Wizard`** primary CTA (`#ea002a`, Super Admin only).
- **WAI-ARIA 5-Tab Bar (`?tab=projects|chat|escalations|dlp|audit`)**:
  1. **`Project Hubs` (Default Tab — eliminates empty-wall crisis)**:
     - Search (`PRJ-XXXX`, client name, company) + filters (`All`, `Hub Enabled`, `Hub Disabled`, `Archived`).
     - Hairline table (desktop) / stacked editorial rows (mobile): Project code & client, Delivery & Progress %, **Inline Hub Toggle** (Kill Switch confirmation modal when disabling) + DLP Mode badge, Active/Pending Seats count + **`Manage Seats & Permissions`** button (opens `HubProvisioningDrawer` right here), and **`Live Chat`** + **`Open Portal ↗`** (`/hub/[projectCode]`).
  2. **`Live Chat & Mirror` (30% / 70% Split-Pane)**:
     - Left rail: Searchable Project Switcher + channel list (`public_project`, `team_internal`, `direct_monitored`, `super_admin_client_only`) with unread counts.
     - Right stage: Reuses `useHubRealtime`, `HubMessageFeed`, `HubMessageItem`, `VoiceWaveformPlayer`, `GoogleDriveCard`, `GoogleDrivePreviewModal`, `HubRightDrawer`, **`Intervene as Manager`** composer for `direct_monitored`, and **`Open Full Portal ↗`**.
  3. **`SLA Escalations`**:
     - Super Admin `Confidential Executive Only` filter (`#fef2f2` callout with lock icon), live SLA countdown timers (`tabular-nums`), inline `assignedTo` dropdown + `status` + `resolutionSummary` textarea + `Save Update` + `Jump to Chat`, and calm editorial empty state.
  4. **`DLP Compliance`**:
     - Sub-view 1: Incident Triage (`Needs Review` [default] / `Reviewed` / `All`), inline `reviewNotes` input, `Redact PII`, `Whitelist Brand Pattern`, `Jump to Channel`.
     - Sub-view 2: **Whitelisted Patterns Manager** — view all `hub_dlp_whitelist` patterns, add custom pattern (`email_address` / `phone_number` / `domain`), or `Remove Pattern`.
  5. **`Activity & Audit Log`**:
     - Filterable timeline from `hub_audit_logs` (`All Events`, `Hub & Kill Switch`, `Seats & Passwords`, `Escalations`, `DLP & Moderation`, `Client Sign-offs`), project filter, date range, UTC timestamps, and `Load More` pagination.

### C. Guided 4-Step Setup Wizard, Copyable Invite Card & Seat Permission Editor
1. **Guided 4-Step Setup Wizard (`ClientHubGuidedWizardModal.tsx` / `HubProvisioningDrawer.tsx`)**:
   - **Step 1 — Select Project & Enable Hub**: Pick `client_works` project (if launched globally) + toggle `Enable External Client Hub Portal`.
   - **Step 2 — DLP & Privacy Policies**: Choose `hard_redact` vs `flag_and_alert` + toggle `can_see_full_team_names` (full agency names vs role aliases).
   - **Step 3 — Provision Client Seat, Password & Permissions**: Name, email, alias, **Admin-Set Password** (direct input + optional "Generate" helper), `client_primary` / `client_stakeholder`, `can_access_financials`, `can_file_escalations`.
   - **Step 4 — Copyable Client Invite Card (`HubInviteCard.tsx`)**: Displays `/hub/login` URL, client email, and the admin-set password (masked/reveal toggle + `Copy Invite Bundle` for manual handoff — zero SMTP required), plus `Set New Password` trigger.
2. **Inline Client Seat Permission & Password Editor (in `HubProvisioningDrawer.tsx`)**:
   - Active seats: inline `member_role` selector, `can_access_financials` & `can_file_escalations` switches, **`Set New Password`** (admin sets password directly on client request), `Revoke Seat`.
   - Revoked/expired seats: shows `revoked_at` timestamp + **`Reactivate Seat`** button.

---

## 4. `/admin/works`, `/admin/works/[id]`, `/admin/my-desk` & `/hub/*` Upgrades

1. **`/admin/works` (`works/page.tsx`, `WorksTableView.tsx`, `WorksBoardView.tsx`, `WorksToolbar.tsx`)**:
   - Query `hub_enabled`, `dlp_client_mode`, client seat count, and unread count; render a **`Client Hub`** column/badge (`Hub Active · N seats` / `Hub Off`) and `Hub Status` filter. Clicking `Hub Active` jumps to `/admin/client-hub?tab=chat&workId=[id]`.
2. **`/admin/works/[id]` (`WorkDetailWorkspaceClient.tsx`)**:
   - Replace the 3 competing Hub header buttons with one crisp Hub status pill; rename external Drive button `"Deliverables Drive"`.
   - Add a dedicated **`Client Hub` editorial panel** showing Portal status, `Client Progress %`, `Visible Deliverables`, provisioned client seats & TTL, **`Manage Hub, Seats & Passwords`** (opens `HubProvisioningDrawer`), **`Open Live Chat`**, and **`Open Client Portal (/hub/[projectCode]) ↗`**.
3. **`/admin/my-desk` (`MyDeskClient.tsx`)**:
   - Render task `description` & `client_summary` briefs and keep submitted `deliverable_drive_url` visible as a clickable link even after `client_approved` / `completed`.
4. **Client Portal (`/hub/*`)**:
   - **`HubWelcomeBanner.tsx`** on `/hub` (when multiple projects) and `/hub/[projectCode]` (top of main stage): shows Seat Role Badge (`Client Primary · Sign-Off Authority` vs `Client Stakeholder · Collaborator`), 4 capability cards (Chat, Voice Notes, Milestones & Sign-Off, Escalations), and `localStorage` persistent `Dismiss` (`44x44px`).
   - Fix `/hub/unavailable` and `/hub/revoked` `Return to sign in` CTA to sign out cleanly before navigating to `/hub/login` (eliminating the redirect loop).
   - Fix `HubWorkspaceClient.tsx` header & `HubLeftRail` active state when `activeView === 'escalations'`.
   - Gate `File Escalation` on `can_file_escalations`, show a read-only explanation badge on Milestones for `client_stakeholder`, wire `GoogleDrivePreviewModal` on Milestone deliverables, surface fallback milestone tasks, wire real per-channel unread counts (`markHubChannelReadAction`), and add voice/Drive/DLP parity to `HubRightDrawer`.

---

## 5. Phased Execution & Verification Order

- **Sprint UX-1 (Backend & DB Extensions + `/admin/client-hub` 5-Tab Control Center + Header Bell)**:
  - Migration `20261203000001`, audit log bug fixes, new Server Actions, `navigationConfig.tsx`, `AdminNotificationBell`, `ClientHubShell` 5 tabs, `ClientHubGuidedWizardModal`, `HubInviteCard`, Seat Permission Editor & Reactivation.
- **Sprint UX-2 (`/admin/works`, `/admin/works/[id]`, `/admin/my-desk` Integration)**:
  - Works Hub column/filter, dedicated `Client Hub` panel + `/hub/[projectCode]` link on project detail, My Desk briefs & completed Drive links.
- **Sprint UX-3 (`/hub/*` Client Portal Polish + Full Verification)**:
  - `HubWelcomeBanner`, `/hub/unavailable` & `/hub/revoked` loop fix, Escalations header/rail fix, permission badges, unread tracking, `HubRightDrawer` parity, `npx tsc --noEmit`, `npm run lint`, `npm run build`, and Playwright R-35 click-through smoke suite.

---

## 6. Post-Migration Performance & Redirect-Loop Hardening

Following the initial Sprint UX-1 through UX-3 rollout, a targeted hardening pass resolved PostgREST schema cache staleness, redundant auth/profile round-trips, and redirect loops:

1. **Auth & Caller Profile Deduplication (`getCachedCallerProfile()`)**: Memoized per-request caller profile resolution via React `cache()` so nested Server Components and Server Actions reuse the authenticated profile without duplicate `profiles` queries.
2. **Parallel Audit & Tab Data Fetching**: Refactored `/admin/client-hub` initial load and audit timeline queries to execute independent Supabase reads in parallel (`Promise.all`), eliminating sequential server waterfalls.
3. **URL Sync Without Soft-Navigation Re-Fetches (`window.history.replaceState`)**: Tab and filter state updates in the Control Center synchronize query parameters via `window.history.replaceState` instead of `router.replace`, preventing unnecessary RSC payload re-fetches on every tab click.
4. **Dynamic Tab Code-Splitting**: Lazy-loaded heavy Control Center sub-tabs (`Live Chat & Mirror`, `SLA Escalations`, `DLP Compliance`, `Activity & Audit Log`, and the Guided Wizard / Provisioning Drawer) via `next/dynamic` so initial `/admin/client-hub` hydration ships only the active tab bundle.
5. **Bounded Queries**: Enforced explicit `.limit(...)` / cursor pagination bounds on Control Center project lists, audit timelines, DLP logs, and notification feeds to prevent unbounded table scans as workspace volume grows.
6. **PostgREST Schema Cache Reload (`NOTIFY pgrst, 'reload schema'`)**: Added explicit schema reload notification after migration DDL changes so newly added columns (`can_see_full_team_names`) and RPCs (`get_admin_hub_notification_counts`) are immediately visible to PostgREST without stale-cache 400/404 errors.
7. **Suspended Account Redirect-Loop Guard (`src/proxy.ts`)**: Extended `isAdminAuthRoute` in `src/proxy.ts` to allow `queryError === 'account_suspended'` alongside `queryError === 'unauthorized_role_access'`, ensuring suspended or inactive staff redirected to `/admin/login?error=account_suspended` remain on the login page instead of bouncing back into `/admin`.
