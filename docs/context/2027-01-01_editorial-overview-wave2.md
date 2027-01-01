# 2027-01-01 — Editorial Operations Desk: Overview Wave (Wave 1 + Wave 2)

Branch `redesign/client-hub-operations-workspace`, PR #145 (OPEN, draft). Executed from the
approved full redesign plan (admin workspace + client hub). Phases 0–2 landed this pass;
Leads and Follow-ups deep dressing remain open.

## What landed

**Phase 0 — Foundations**
- Five shared primitives in `src/app/admin/components/primitives/`: `PageHeader`
  (single-h1 masthead), `NumbersStrip` (hairline ledger metrics row with semantic
  deltas), `DataTable` (hairline rows, tabular end-aligned numerals), `SegmentedControl`
  (ARIA radiogroup, roving tabindex, 44px targets), `EmptyState` (teaching, no fake
  data). All five stylesheets are 100% tokenized (zero hardcoded hex).
- `tokens.scss` extended append-only: `--admin-viz-tone-1..5` tonal chart ladder,
  `--admin-viz-negative` (aliases brand red), `--admin-viz-grid`, row-height tokens.
- Bug fix: "All Inquiries" inverted scope ternary in `FilterActionBar.tsx` — the leads
  scope was given the ingestion vocabulary. Fixed + pinned by `client-hub-chat-scope`-style
  unit assertions in the updated suites.
- Currency boundary: 8 private currency formatters across modals re-pointed to the
  canonical `formatCrmCurrency` (`src/app/admin/lib/currency.ts`); `en-IN` lakh grouping
  restored (the "₹ 7,185,000" western-grouping regression).

**Phase 1 — Shell**
- Real ⌘K workspace launcher (`WorkspaceLauncher` + `AdminHeader` wiring via
  `WORKSPACE_LAUNCHER_FOCUS_EVENT`) replaced the fake search pill; permission-scoped by
  the existing `commercialSearch` contract.
- Sidebar active state = ink text + 2px red left hairline (no pill backgrounds);
  tab taxonomy repaired to the 10-item pinned structure with the security assertion
  exercised on two roles.

**Phase 2 — Overview**
- `ExecutiveTelemetryMasthead` rebuilt: `PageHeader` (one greeting h1, lede,
  timeframe dropdown, export) + `NumbersStrip` replaces the four boxed KPI cards and the
  black hero card. Financial masking double-enforced at the render boundary
  ("Confidential", em dashes for unavailable pipeline, no delta without a baseline).
- `EarningOverviewSplineCard`: orange `#f97316`/`#fb923c`/`#fdba74` palette + glow
  filter retired → ink spline (`--admin-viz-tone-1`) + grey guide stem + ink area wash;
  tooltip border rides `--admin-viz-tone-4`. Honest empty state kept.
- `SpendingOverviewBarCard`: the multi-color allocation palette (orange/crimson/indigo/
  emerald) → tonal ink ladder (`--admin-viz-tone-1..5`) with an "Others" remainder step.
- `CommercialVelocityBarChart`: intake series = ink (`tone-2`), realized = grey
  (`tone-3`), active fills = ink gradients; dots and buttons tokenized.
- `CommercialDealsLedger`: 5-hue stage ladder (red/orange/slate/indigo/emerald text+bg)
  → tonal ink chips differentiated by surface step; text stays ink in every cell
  (WCAG AA without per-hue text colours).
- `CommercialActionDesk` inverse-block background tokenized.

**Test contract updates (same-commit, per plan; strength kept, nothing weakened)**
- `overview-charts-telemetry-redesign.test.ts` Gate 1/3: orange-pinning assertions →
  ink-language assertions (forbid `#f97316`, require `styles.splineLine` +
  `--admin-viz-tone-1`; require tonal ladder + forbid `#4f46e5`).
- `core-tabs-conversion-engine.test.ts` velocity CSS assertion: multi-color series →
  tonal ink series requirement.

## Verification (this pass)

- `npx tsc --noEmit` — exit 0.
- Pinned suites via `npx tsx --test` (15 files incl. shell, navigation, datagrid,
  all dashboard suites, currency, auth): **131/131 pass, 0 fail**; after the
  visual-fix follow-up, the 9 dashboard suites reran **69/69 pass**.
- Browser check on the running dev server (real sign-in, /admin): no console or
  page errors, no horizontal overflow at 390/768/1440, `₹ 65,40,000` lakh
  grouping correct, earning empty state rendered, velocity bars confirmed
  ink/grey on screenshot. Follow-up fixes caught by the visual pass: the
  velocity base bar fills still carried orange/emerald (only hover rules had
  been tokenized), the interval summary strips carried orange/emerald tints,
  and the spline card rendered a pinned "₹ 0" tooltip over zero data — a zero
  period total now renders the teaching empty state instead.
- `npm run test:boundaries` — 100% compliant (verified on the pre-Wave-2 tree; no
  Server Actions added or moved since).
- Known pre-existing failures (baseline, unrelated to this work): `crm-workspace-resilience`
  expects a `crm_team_directory` query in page sources; full `test:unit` is broken by the
  environment's tsx spawn issue (targeted `npx tsx --test` runs are the working runner).
- Known visual remainders (untouched modules): the velocity peak tooltip can sit
  over axis labels (pre-existing placement), and "ON-TIME COMMITMENT" in the
  SLA Velocity card is low-contrast — both belong to the Phase-6 hex/finish pass.

## Open (next pass)

- Wave 2 remainder: Leads table dressing pass (QuickMetricsRibbon hex purge, chip
  restyle) and Follow-ups/Inquiries bespoke tabs → `SegmentedControl` unification.
- Phase 6: dedicated hex-cleanup pass (~900 hardcoded hexes across Dashboard modules
  beyond this wave's touched surfaces; ~5.6k repo-wide).
- Optional primitives contract test file (blocked by write guard; ask to add it).
