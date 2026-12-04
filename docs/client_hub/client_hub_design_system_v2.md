# Client Hub & Client Portal — ClickUp / Slack Modern Workspace Design System (`v2.0`)

**Scope:** Strictly `/admin/client-hub/*` (Internal Agency Control Center & Project Console) and `/hub/*` (External Client Portal). The rest of the `/admin` CRM (`Overview`, `Leads`, `Deals`, `Works`, `Team`, `Analytics`) remains untouched.  
**Status:** Design System & Philosophy Specification — Awaiting User Approval before implementation.

---

## 1. Philosophy Shift: Why We Are Replacing the Old Look

| Dimension | Old (`v1` Warm-Paper Boxes) | New (`v2` ClickUp + Slack Workspace) |
| :--- | :--- | :--- |
| **Visual Contrast** | Beige `#f5f5f3` + white boxes + thin gray borders everywhere (flat, low energy). | **High-contrast Dark Space/Channel Rail (`#181920`)** anchored beside a **crisp Alabaster/White Stage (`#f8f9fb` / `#ffffff`)**. |
| **Color Hierarchy** | Monochrome black/gray with only occasional red. | **Purposeful ClickUp Space & Status Colors**: Indigo (`#4f46e5`), Emerald (`#059669`), Teal (`#0d9488`), Amber (`#d97706`), Crimson (`#ea002a`). |
| **Chat Experience** | Boxed cards, 4 always-visible emoji circles, 4 text buttons, overflowing 1-line `<input>` bar. | **True Slack Stream**: Borderless grouped rows, `36px` colored avatars, `count > 0` pill reactions, floating hover toolbar, unified multi-line composer. |
| **Navigation & Width** | Double/triple sidebars squeezing content off the right edge. | **ClickUp Unified Rail (`232px` dark rail) + `minmax(0, 1fr)` fluid stage**, strict `min-width: 0` & `overflow-x: hidden` (`320px`–`1920px`). |
| **Density & Rhythm** | Oversized empty padding and lonely floating cards. | **Compact SaaS Operational Density**: Tinted header bands, inline status pills, grouped task/channel lists, `100dvh` viewport-locked chat. |

---

## 2. Scoped Design Token Contract

Scoped strictly to `[data-hub-root='true']` (`/hub/*`) and `[data-client-hub-workspace='true']` (`/admin/client-hub/*`):

### A. Dark Space / Channel Rail (Slack + ClickUp Sidebar)
```scss
--ch-rail-bg: #181920;
--ch-rail-surface: #22242d;
--ch-rail-hover: rgba(255, 255, 255, 0.07);
--ch-rail-active-bg: rgba(234, 0, 42, 0.16);
--ch-rail-active-accent: #ea002a;
--ch-rail-ink: #f4f5f7;
--ch-rail-ink-secondary: #c4c9d4;
--ch-rail-ink-muted: #8b92a2;
--ch-rail-border: rgba(255, 255, 255, 0.08);
```

### B. Crisp Stage, Tinted Panels & Borders
```scss
--ch-canvas: #f8f9fb;
--ch-surface: #ffffff;
--ch-surface-tinted: #f1f4f9;
--ch-surface-hover: #f4f6fa;
--ch-border: #e5e7eb;
--ch-border-strong: #d1d5db;
--ch-ink: #111827;
--ch-ink-secondary: #4b5563;
--ch-ink-muted: #6b7280;
```

### C. Semantic ClickUp / Slack Palette *(WCAG AA >= 4.5:1 verified on `#ffffff`)*
- **Crimson (Primary CTA / Urgent SLA / Unread / Kill Switch)**: `--ch-crimson: #ea002a`, hover `#c40023`, text-on-tint `#9c001e` on `#fff1f2`.
- **Emerald (Live Portal / Approved / On Track)**: `--ch-emerald: #059669`, text `#065f46` on `#ecfdf5` (`border: #a7f3d0`).
- **Indigo-Violet (Client Primary / Seats / Active Workspaces)**: `--ch-indigo: #4f46e5`, text `#3730a3` on `#eef2ff` (`border: #c7d2fe`).
- **Teal (Live Channels / Voice / Sync)**: `--ch-teal: #0d9488`, text `#115e59` on `#f0fdfa` (`border: #99f6e4`).
- **Amber (Pending Sign-Off / At Risk / DLP Flag)**: `--ch-amber: #d97706`, text `#92400e` on `#fffbeb` (`border: #fde68a`).

### D. Typography & Geometry
- **Display**: `var(--font-circular)` (`-0.02em` tracking, `font-weight: 600`)
- **UI & Chat Prose**: `var(--font-graphik)` (`13.5px–14px` body, `line-height: 1.48`)
- **Codes / Timestamps / Counters**: `var(--font-admin-code)` + `font-variant-numeric: tabular-nums`
- **Radii**: `8px` controls/rows/avatars, `12px` workspace panels, `9999px` status/unread pills.

---

## 3. Component & Layout Blueprints

### 1. `/admin/client-hub` (Portfolio Workspace)
- **Compact ClickUp Header + Colored KPI Strip**:
  - Clean header with `+ Provision New Hub` (`#ea002a`) + segmented view tabs (`All Portals`, `Live Chat Desk`, `SLA Escalations`, `DLP Compliance`, `Audit Trail`).
  - 4 **Tinted Semantic Scorecards** (Indigo `Active Portals` with SVG arc, Emerald `Provisioned Seats` with stacked avatar ratio, Teal `Unread Channels` with live pulse, Crimson/Amber `Governance & SLA`).
- **ClickUp-Style Space Rows / Cards**:
  - Colored Space monogram square (`32px`, deterministic hue from project code) + `PRJ-XXXX` + Company & Contact.
  - Inline colored status pill (`Live` Emerald pulsing dot / `Locked` Slate), DLP chip, stacked colored seat avatars, compact progress bar, and clean `Open Workspace →` + `Portal ↗`.
  - **Zero** duplicate side inspector on the index page.

### 2. `/admin/client-hub/[workId]` (Dedicated ClickUp + Slack Project Console)
- **Unified Dark Rail (`232px` `#181920` on `>= 1100px`, drawer/pill bar `< 1100px`)**:
  - Top: `← All Portals` + Project Space badge (`PRJ-XXXX`, Company, `LIVE`/`LOCKED` pill, `52px` progress arc).
  - **Section Nav**: `Command Overview`, `Users & Passwords`, `Milestones & Sign-Offs`, `Escalations & DLP`, `Audit Trail` (with colored count pills).
  - **Direct Slack Channel Tree (Visible Right in the Rail!)**: `#general`, `#design`, `#development`, `#financials`, `#internal-ops` + monitored DMs with unread counts — clicking any channel opens `Live Chat` directly on that channel! *(Eliminates the triple-sidebar problem completely — 1 unified rail instead of 2 side-by-side rails!)*
  - Footer: `Open Client Portal ↗` + `View in Works`.
- **Rich Multi-Module `Command Overview` Stage**:
  - Colored Portal Status Banner + 4 tinted telemetry cards + asymmetric `65% / 35%` workspace (compact channel cards with no `#slug #slug` duplication, milestone progress bars, client seat quick-add/reset, DLP/team-name controls, recent audit feed).

### 3. Slack Message Stream & Multi-Line Composer *(Shared by Admin Live Chat & `/hub/[projectCode]`)*
- **Borderless Slack Message Stream (`HubMessageItem`)**:
  - `36px × 36px` colored monogram avatar + `Author` + `Role Pill` + `Tabular Time`.
  - Message grouping (consecutive messages from same user within 5 min collapse avatar/header and show hover time in left gutter).
  - Reaction pills rendered **only when `count > 0`**; inline `N replies · View thread →` link when `reply_count > 0`.
  - **Floating Hover / `:focus-within` Action Pill** (`top: -14px; right: 16px`): Quick React (`👍 ✅ 🔥 👀`), Reply in Thread, Quote, Edit, Delete (`⋯` trigger on mobile).
- **Slack / ClickUp Multi-Line Composer (`HubMessageFeed` & `HubRightDrawer`)**:
  - Single bordered box (`width: 100%; min-width: 0; border-radius: 10px`) with auto-growing `<textarea>` (`Enter` send, `Shift+Enter` newline) + collapsible Drive URL attachment bar + compact bottom toolbar (`+ Drive Link`, `Voice Note`, `Send` / `Intervene as Manager`).

### 4. `/hub/[projectCode]` (External Client Portal)
- Shares the exact same **Dark Space/Channel Rail (`#181920`) + Crisp White Stage (`#ffffff`) + Slack Message Stream & Composer**, so clients experience a cohesive, flagship Slack/ClickUp-grade portal.

---

## 4. Responsive & Zero-Overflow Guarantee (`320px`–`1920px`)
- Shell & stage lock: `.mainViewport` (`max-width: calc(100% - var(--sidebar-width, 240px)); overflow-x: hidden;`), `.contentContainer` (`overflow-x: hidden;`), `minmax(0, 1fr)` on every grid, `min-width: 0` on every flex child, `height: calc(100dvh - 180px)` viewport-locked chat, and `44px` minimum touch targets.
