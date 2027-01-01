# Glass Shell + Living-Colour Dashboard — Wave 3 Register (2027-01-01)

Branch `redesign/client-hub-operations-workspace`, PR #145 (OPEN/DRAFT, never auto-merged).
Continues [2027-01-01_editorial-overview-wave2.md](2027-01-01_editorial-overview-wave2.md).

## User complaints that drove this wave

1. **Double gutter on Overview** — `PageHeader` stacked a second horizontal padding on top of the
   shell container, and the Overview root capped at `max-width: 1760px`, so Overview had ~2× the
   gutter of every other tab. Fix: `PageHeader.module.scss` no longer owns horizontal padding
   (`AdminWorkspaceShell` / `admin-shell.module.scss` is the single gutter owner); the Overview-only
   1760px cap is gone from `OverviewWorkspace.module.scss`.
2. **Ink-only charts read as a black bar** — the "tonal ink ladder only" rule from wave 2 (pinned by
   test) stripped all hue from the dashboard. User overruled it: colour returns **with roles**.
   `tokens.scss` now defines the `--admin-data-hue-*` role ladder (primary indigo `#6366f1`,
   primary-deep `#4338ca`, teal, violet, amber, neutral) alongside the neutral `--admin-viz-tone-*`
   ladder. Earning Overview spline rides `--admin-data-hue-primary` (neutral dashed stem stays on
   `--admin-viz-tone-4`); velocity bars are indigo intake / teal realized; Practice Allocation is the
   living-colour role ladder with a neutral remainder segment. Red `#ea002a` stays budget-locked to
   CTA/negative/SLA/destructive. Generic blue `#2563eb` and slop orange `#f97316` remain banned.
3. **Flat sidebar/topbar** — glass treatment (translucent surface + `backdrop-filter`) on
   `AdminSidebar` / `AdminHeader` / `WorkspaceLauncher`, per user's "liquid glass" direction.

## Additional completion work in this wave

- **Follow-ups queue switch unified** on the shared `SegmentedControl` radiogroup via new
  `src/app/admin/(workspace)/tasks/components/FollowUpQueueTabs.tsx` (roving tabindex, URL param
  reads stay fail-closed through `parseFollowUpQueue`). The dead 4-card grid styles
  (`.queueTab*`, per-queue hue chips) were removed from `tasks.module.scss` and the Suspense
  skeleton in `tasks/loading.tsx` now mirrors the segmented control.
- **Banned-hex sweep**: the last three hardcoded series fallbacks in
  `PipelineAllocationCard.tsx` (2× `#6366f1`, 1× `#ea002a`) now ride
  `var(--admin-data-hue-primary)`. Sweep for `#2563eb` / `#f97316` / `#4f46e5` in admin source is
  clean (`CrmToastHost`/`UpcomingSlaCard` indigo accents predate this branch and are not series
  colours; out of scope here).
- **Test contract updates (same commit as the change they describe, strictness kept)**:
  - `overview-charts-telemetry-redesign.test.ts` Gates 1/3 re-pin the spline to
    `--admin-data-hue-primary` + neutral stem, and the allocation to the `--admin-data-hue-*` role
    ladder (still forbids `#2563eb`, `#f97316`, `#4f46e5`).
  - `core-tabs-conversion-engine.test.ts` re-pins `CommercialVelocityBarChart` to
    `--admin-data-hue-primary`/`-teal` + Helvetica Neue numerals.

## Verification on the final code

- `npx tsc --noEmit` — exit 0.
- Seven pinned suites (`phase-1-redesign-tokens-and-shell`, `leads-kpi-card-filters`,
  `core-tabs-conversion-engine`, `overview-charts-telemetry-redesign`,
  `revenue-dynamics-and-pipeline-allocation`, `dashboard-server-assembly`,
  `dev-404-and-sass-clean`) — 66/66 pass, exit 0.
- `npm run test:boundaries` — 100% Server Action boundary compliance, exit 0.
- Browser (dev :3004, signed in as `admin@marcaubi.com`): Overview, Follow-ups, Leads, Client Hub,
  Ingestion at 1440×900 and 390×844 — no horizontal overflow, no blank pages, no error overlays.
  Follow-ups segmented switch renders `Overdue (7) · Due Today (7) · Upcoming (23) · Unassigned (1)`;
  Overview shows the living-colour allocation ladder and honest zero-revenue empty state.
- Pre-existing baseline failures (not from this branch's work): `tests/analytics/kpi_rpc_and_api.test.ts`
  (12 failures — dead DB host `base`), plus 8 stale DB/env-content pins in security, directory and
  temp-password suites (e.g. `TEMP_PASSWORD_TTL_HOURS=72`). 20 fail / 1475 pass / 19 cancelled on
  the untouched baseline.

## Known follow-ups (open, not this wave)

- Hydration attribute-mismatch console warning on `/admin/leads`
  (`LeadsWorkspaceLoader` → `LeadsWorkspaceContent`); renders and behaves correctly, cause not yet
  root-caused.
- Phone-width advisories: 11px nav/meta text and the deals legend filter chips below 24px tap width.
- `graphify-out/graph.html` 404 in dev: the folder is repo-only, not a `public/` route.
