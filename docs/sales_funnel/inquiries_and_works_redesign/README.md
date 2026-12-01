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
   - Rebuilt from scratch with **`[Table | Board | Accounts]`** views, 4 interactive KPI cards with on-card `Clear ×`, `+ New Project` creation modal, 4-tab `WorkCommandDrawer` (`Overview & Edit`, `Milestones & Deliverables` full CRUD, `Team Assignment`, `Activity History`), and **`+ New Offer / Upsell`** deep-link prefill into `/admin/leads`.

4. **Funnel Navigation & IA**
   - Ordered sidebar `Work` group: `Overview -> Follow-ups -> Inquiries -> Leads -> Deals -> Client works`.
   - Unified `Inquiries` labels across breadcrumbs & permission config, aligned mobile drawer brand header, and wired originating-inquiry traceability into `LeadDossierWorkspaceClient`.
