# Client Hub Sprint 3: Agency Works Governance, Squad Roster & Staff My Desk

## Summary
Implements Sprint 3 of `docs/client_hub/marca_ubi_client_hub_master_prd.md` on `client-hub-sprint-3/admin-works-team-mydesk` targeting `client-hub`:

1. **Hub Squad, Deliverable Task & Internal Note Server Actions (`src/app/actions/client-hub-tasks.ts`)**
   - `assignWorkMemberAction`: Super Admin assigns `manager` / `employee` / `freelancer` / client seats; active project Managers assign `employee` / `freelancer` seats with discipline tags, optional expiry, and monitored DM flags.
   - `upsertWorkTaskAction`: Super Admin / active Project Manager creates or updates milestone-linked `work_tasks` with Google Drive URL normalization (`parseGoogleDriveUrl`), client-visibility flag, and strict calendar due dates.
   - `updateMyDeskTaskStatusAction`: Assigned contributors (`employee`, `freelancer`, `manager`, `admin`) transition tasks through `todo` -> `in_progress` -> `in_review` -> `client_approval` and attach Drive deliverables while locking `client_approved` / `completed` tasks.
   - `clientRespondDeliverableAction`: External `client_primary` seats approve deliverables (`client_approved`, posting a `#general` `milestone_card` system event) or request revisions (`revision_requested` with mandatory feedback).
   - `addTaskInternalNoteAction`: Agency-only internal notes (`hub_task_internal_notes`) strictly isolated from client portals, with `hub_audit_logs` telemetry on governance actions.

2. **Delivery Personnel Provisioning (`src/app/lib/team-schemas.ts`, `src/app/actions/team.ts`, `src/app/admin/components/modals/AddTeamMemberModal.tsx`)**
   - Added `createDeliveryStaffSchema` and `createDeliveryStaffUser()` forcing `allowed_tabs: []`, `account_domain: 'internal_crm'`, and all-false commercial `feature_permissions` with two-phase Auth `createUser` + compensating `deleteUser` rollback.
   - Upgraded `AddTeamMemberModal.tsx` with a dedicated `Delivery Personnel (My Desk Only)` optgroup (`employee`, `freelancer`) that hides commercial CRM tab checkboxes.

3. **Isolated Staff Workbench (`/admin/my-desk`)**
   - `src/app/admin/my-desk/{layout.tsx,page.tsx,MyDeskClient.tsx,MyDeskSignOutButton.tsx,MyDesk.module.scss}` lives outside `(workspace)/` with zero CRM leads/deals/analytics chrome.
   - Queries strictly `work_tasks` assigned to `user.id`, `hub_projects_safe` (zero commercial fields), and `hub_task_internal_notes`.

4. **Works Detail Governance & Hub Mirror (`src/app/admin/(workspace)/works/[id]/`)**
   - Added semantic Hub status pill, **`Open Hub Mirror`** preview toggle, and Super Admin **`Client Hub Controls`** 480px focus-trapped slide-over drawer (`HubProvisioningDrawer.tsx`) for `hub_enabled` kill switch, `dlp_client_mode`, client seat provisioning, 72h password resets, and instant seat revocation.
   - Added `SquadRosterPanel.tsx` and milestone-grouped `WorkTasksAccordion.tsx`.

## Verification Evidence
- `npx tsx scripts/verify-hub-sprint-3.ts` (TypeScript `tsc --noEmit`, `eslint --max-warnings=0`, `npm run test:boundaries`, static zero-slop/security scan, 9/9 unit tests) — **PASSED**
- `npm run build` (55/55 static pages, dynamic routes including `/admin/my-desk` and `/admin/works/[id]`) — **PASSED**
