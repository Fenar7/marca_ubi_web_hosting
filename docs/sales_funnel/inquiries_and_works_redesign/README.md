# Inquiries (`/admin/ingestion`) & Client Works (`/admin/works`) Production Rebuild

- **Branch:** `redesign/inquiries-works-production-rebuild` (branched from `redesign/core-tabs-conversion-engine`)
- **Database Migration:** `supabase/migrations/20261201000001_inquiries_works_production_engine.sql`

## Architectural Changes

1. **Database & Funnel Integrity (`20261201000001`)**
   - Guarded `auto_spawn_client_work_on_conversion()` against `synthetic_benchmark` / `simulated` leads and purged 1,249 auto-spawned synthetic rows from `public.client_works`, restoring true active portfolio totals.
   - Extended `public.client_works` (`account_lead_id`, `notes`, `deliverables_url`, `archived_at`, `is_sample`), added RLS-protected `public.work_activities`, and added single-scan `public.get_works_workspace_summary(...)`.
   - Extended `public.inquiries` with SLA fields (`first_responded_at`, `sla_due_at`), `preferred_channel`, `expected_value`, `priority`, `archived_at`; expanded `inquiry_activity.event_type`; decoded legacy double-encoded HTML entities; and installed `promote_inquiry_to_lead`, `unlink_inquiry_lead`, `bulk_triage_inquiries`, `log_inquiry_touchpoint`, and `get_inquiry_duplicate_summary`.

2. **Inquiries (`/admin/ingestion`) Production Rebuild**
   - Unified KPI card population and inbox row scoping (`Live only` default with explicit `Show Test` toggle) eliminating count mismatches.
   - Rebuilt desktop table, `<760px` mobile cards, 4 interactive KPI filter cards with sibling `Clear` links, debounced search, filter popover, removable filter chips, inline owner selector, bulk triage floating bar, duplicate badges, SLA status pills, IST localized timestamps, and single-`<main>` detail workbench with direct **Qualify & Convert to Lead/Deal**.

3. **Client Works (`/admin/works`) Production Rebuild**
   - Parallel SSR (`Promise.all`) with `get_works_workspace_summary`, paginated `.range()` queries (`25/page`, eliminating 1,000-row limits), non-viewer staff filtering, and strict `canViewFinancials` column omission.
   - Rebuilt from scratch with **`[Table | Board | Accounts]`** views, 4 interactive KPI cards with on-card `Clear ×`, `+ New Project` creation modal, **6-column unclipped desktop table** linking directly to the dedicated **`/admin/works/[id]`** full-page command workspace (replacing `WorkCommandDrawer`, with `?workId=` legacy redirect), and **`+ New Offer / Upsell`** deep-link prefill into `/admin/leads`.

4. **Funnel Navigation & IA**
   - Ordered sidebar `Work` group: `Overview -> Follow-ups -> Inquiries -> Leads -> Deals -> Client works`.
   - Unified `Inquiries` labels across breadcrumbs & permission config, aligned mobile drawer brand header, and wired originating-inquiry traceability into `LeadDossierWorkspaceClient`.

## Follow-Up Remediation (`redesign/works-detail-and-unified-ui`)

1. **Dedicated `/admin/works/[id]` Command Page & Streamlined `/admin/works` Table**
   - Replaced cramped `WorkCommandDrawer` with dedicated full-page route (`page.tsx`, `WorkDetailWorkspaceClient.tsx`, `WorkDetail.module.scss`, `loading.tsx`, `error.tsx`, `not-found.tsx`) using an asymmetric 7/5 layout for milestones CRUD, scope/schedule/brief editing, stage & health governance, leadership assignment, archive/delete controls, and immutable `work_activities` timeline.
   - Streamlined `WorksTableView.tsx` to 6 unclipped columns fitting standard admin viewports and added `?workId=` redirect in `/admin/works/page.tsx`.
   - Fixed `NewProjectModal` z-index (`--admin-z-modal`) and sticky footer containment.

2. **Global Typography, Form Control Inheritance & Canonical Z-Index Tiers**
   - Applied `fontVariables` classes directly onto `document.body` in `AdminRootClientProvider.tsx` and enforced `[data-admin-root="true"] :where(button, input, select, textarea) { font-family: inherit; }` in `src/app/admin/styles/tokens.scss`.
   - Standardized canonical `--admin-z-*` tiers (`header: 100`, `sidebar: 120`, `drawer: 200`, `dropdown: 300`, `modal: 1000`, `modal-nested: 1100`, `toast: 99999`) and purged legacy `--font-admin-sans`, `MessinaSansBook`, `Arial`, undefined `--font-mono`, and cold-slate hex tokens across CRM stylesheets.

3. **Unified Editorial Luxury Modal Suite & Quick-Access CRM Polish**
   - Unified all 8 CRM modals (`NewLeadModal`, `EditLeadModal`, `AddTeamMemberModal`, `ConvertLeadToDealModal`, `StageTransitionModal`/`LostReasonModal`/`ConvertedCelebrationModal`, `OnHoldModal`, `BatchReassignModal`, `BatchStageModal`) around `UnifiedModal.module.scss` Editorial Luxury surfaces, `44px` hit targets, `defaultCountry="IN"`, and plain copy.
   - Upgraded `WorkspaceLauncher` (`⌘K`) with role-gated Quick-Create actions (`New Lead`, `Add Inquiry`, `Add Team Member`, `New Client Project`), unified `#ea002a` header CTAs (`⌘L`, `⌘M`), added 1-click inline stage movement on `/admin/deals` (`DealCard`, `DealsTable`), and linked `/admin/works/[id]` from Lead Dossier and Won celebration modal.

4. **Dev Server Route Stability, Admin Catch-All 404 Boundaries & Zero-Warning Sass Migration**
   - Added `scripts/dev-launcher.js` (`package.json` `"dev"` and `"dev:clean"` via `--webpack` on Windows) with pre-flight port `3003` listener detection, orphaned lock recovery when idle, `NEXT_DIST_DIR` awareness, and pre-start `.next/dev` purge—eliminating mixed multi-day artifacts and Next 16 Turbopack's Windows shallow-route `routes.d.ts` cutoff (`10` vs `49` discovered routes).
   - Added `src/app/admin/(workspace)/[...not-found]/page.tsx` (`notFound()`) so unmatched CRM workspace URLs remain inside `AdminWorkspaceShell`, updated `WorkspaceNotFound` flex centering (`flex: 1; min-height: 60vh`), removed `SmoothScrollGate` SSR `BAILOUT_TO_CLIENT_SIDE_RENDERING`, and guarded `_not-found` in `ChatPodBoundary`.
   - Extracted `next.config.ts` `sassOptions.additionalData` into `src/app/styles/_legacy-tokens.scss` (forwarded via `client-mixins.scss`), converted `globals.scss` and `31` `.module.scss` files from `@import` to `@use`, and replaced all `6` `lighten()` calls with `color.adjust(...)` (`0` warnings across all `172` `.scss` entrypoints).
