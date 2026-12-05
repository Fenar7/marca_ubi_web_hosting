# Marca Ubi Client Hub — V4 Flagship UI/UX Redesign Plan

**Status:** Full Audit & Architecture Complete — Awaiting User Approval (`proceed` to implement)
**Design Direction:** `Marca Ubi Commercial Desk` (`Overview` Obsidian Anchor + `Analytics` Semantic Tints + `team/[id]` Top-Accented Scorecards + `works/[id]` Asymmetric Command Layout)

---

## 1. Exact Root-Cause Diagnosis (From Screenshots & Flagship Comparison)

1. **Duplicate / Confused Responsibilities on `/admin/client-hub` (`Screenshot 2026-12-04 203133.png`)**:
   - Putting the Obsidian Inspector on the right of `/admin/client-hub` duplicated the `/admin/client-hub/[workId]` detail page (`Activate Portal`, `DLP Mode`, `Show Full Team Names`, `+ Add Client User`, `Open Portal`), making the index split-brain and redundant.
   - Meanwhile, the cards themselves were plain white/gray boxes lacking semantic color tints (`AnalyticsMasthead`: Indigo/Emerald/Teal/Rose) or top-border accents (`CommercialVelocityScorecards`).
2. **Plain, Empty-Feeling `/admin/client-hub/[workId]` (`Screenshot 2026-12-04 203143.png`)**:
   - Hiding all functionality behind 5 horizontal tabs caused the default `Overview & Governance` view to show only 2–3 small isolated white boxes floating on `#f5f5f3` with huge empty voids.
   - Missing a **persistent left project sidebar/rail** and missing **co-located rich visual modules** (live channel previews, client seat avatars, milestone progress breakdown, recent audit feed, and colored semantic status/telemetry).

---

## 2. Clean 3-Route Separation of Concerns

| Route | Ownership |
| :--- | :--- |
| **`/admin/client-hub`** | **Full-Width Portfolio Index & Cross-Project Desk**: Portfolio overview of all client portals, cross-project `Live Chat Desk`, `SLA Escalations`, `DLP Compliance`, and `Audit Trail`. **Zero right-side Command Inspector.** |
| **`/admin/client-hub/[workId]`** | **Dedicated 2-Column Executive Project Console**: `280px` Persistent Project Rail + Rich Multi-Module Main Stage for managing one project's Portal Switch, DLP/Privacy, Client Users & Passwords, Live Chat, Milestones & Sign-Offs, Escalations/DLP, and Audit Trail. |
| **`/admin/works/[id]`** | **Internal Agency Delivery Workbench**: Internal squad, tasks, commercial lead/deal links (linked from `View in Works`). |

---

## 3. `/admin/client-hub` Redesign (Portfolio Index — No Redundant Inspector)

1. **Obsidian Executive Hero Band (`#111318` -> `#1b1e26`, `16px` radius, subtle `rgba(255,255,255,0.14)` top rim)**:
   - Top row: Title `Client Hub Control Center` (`#ffffff`) + concise subtitle + Crimson CTA `+ Provision New Hub` (`#ea002a`) + frosted `Audit Trail` jump.
   - Integrated 4-column Obsidian telemetry bar (with `1px rgba(255,255,255,0.08)` top divider, Emerald `#10b981` live dot + proportion arc, `#ea002a` unread/attention highlights, `tabular-nums`).
2. **Global Cross-Project Underline Tabs**:
   - `All Portals` | `Live Chat Desk` | `SLA Escalations` | `DLP Compliance` | `Audit Trail`.
3. **Full-Width `All Portals` Portfolio Surface** (with `List` [default] / `Card Grid` toggle + Search & Filter pills `All`, `Live`, `Locked`, `Needs Attention`, `Delivered`):
   - **Project Identity**: Raycast `[PRJ-XXXX]` monospace pill + Company/Client + `service_scope`.
   - **Delivery & Progress**: `32px` SVG radial progress ring + semantic health pill (`On Track` Emerald / `At Risk` Amber / `Blocked` Crimson).
   - **Portal & DLP State**: Emerald `Hub Live` (6px pulsing radar dot) vs Slate `Hub Off` + DLP policy chip (`Hard Redact` / `Flag & Alert`).
   - **Client Users & Channels**: Overlapping **Semantic Avatar Initials Stack** (`client_primary` Obsidian, `client_stakeholder` Slate, `staff` Stone) + active channels count + `Last Client Activity` timestamp + `#ea002a` unread badge.
   - **Severity & Actions**: Conditional Notion-style SLA/DLP callout chip (`3px` `#ea002a` / `#b45309` left border) + **`Open Workspace →`** (`/admin/client-hub/[workId]`) and **`Portal ↗`** (`/hub/[projectCode]`).

---

## 4. `/admin/client-hub/[workId]` Redesign (Persistent Project Rail + Rich Multi-Module Stage)

### A. `280px` Persistent Left Project Rail (Sticky on `>=1024px`, Drawer/Top Bar on Mobile)
1. **Back Link**: `← All Portals` (`/admin/client-hub`).
2. **Obsidian Project Identity Card** (`#111318` surface): `PRJ-XXXX`, `Live`/`Locked` pill, Company & Primary Contact, `52px` SVG Progress Ring (`#ea002a` / `#10b981` arc) + `delivery_stage`.
3. **Vertical Workspace Navigation** (`44px` items, `#ea002a` active left bar, live `tabular-nums` badges):
   - `Command Overview` (default)
   - `Client Users & Passwords` (seat count badge)
   - `Live Chat & Channels` (unread count badge)
   - `Milestones & Sign-Offs` (pending approval/revision badge)
   - `Escalations & DLP` (`openEsc + unreviewedDlp` badge)
   - `Audit Trail`
4. **Rail Footer**: `Open Client Portal ↗` (`/hub/[projectCode]`) + `View in Works` (`/admin/works/[id]`).

### B. Rich Multi-Module `Command Overview` Stage (Zero Empty Void)
1. **Portal Status & Quick-Switch Banner**: Full-width semantic banner (`#ecfdf5`/`#065f46` when Live, `#fafaf8`/`#111111` when Locked) with Portal URL copy button, `last activated` timestamp, and Super-Admin `Activate Client Hub` / `Lock Portal (Kill Switch)` button.
2. **4-Cell Semantic Telemetry Strip** (matching `team/[id]` 3px top accents + `Analytics` icon tints):
   - `Client Progress` (Emerald `#059669`), `Client Seats` (Indigo `#4338ca`), `Channel Activity` (Teal `#0f766e`), `SLA & DLP Queue` (Crimson `#ea002a` / Amber `#b45309`).
3. **Asymmetric `65% / 35%` Command Grid**:
   - **Left Column (`65%`)**:
     - **Active Channels & Latest Messages Preview**: Lists project channels (`#general`, `#deliverables`, `#financials`, `#executive-support`) with unread badge, latest message snippet/timestamp, and `Open Chat →` (jumps to `Live Chat & Channels` for that channel).
     - **Milestones & Deliverables Breakdown**: Milestone progress bars + client-visible deliverable status summary (`client_approval`, `revision_requested`, `client_approved`) with `Manage Sign-Offs →`.
   - **Right Column (`35%`)**:
     - **Client Seats & Quick Invite Card**: `+ Add Client User` (`AddClientUserModal`), semantic avatar list with role & status + `Reset Password` / `Manage Users →`.
     - **DLP & Identity Governance**: Inline `dlp_client_mode` selector + `can_see_full_team_names` toggle.
     - **Recent Project Audit Trail**: Latest 5 `hub_audit_logs` events with UTC timestamps + `View Full Log →`.

---

## 5. Backend Data Extensions Needed
Extend `HubControlCenterProjectRow` and `loadControlCenterTabDataAction()` (`src/app/actions/client-hub-control-center.ts`) + `loadSingleProjectHubDetailAction(workId)` to also return:
- `client_users`: `{ user_id, public_display_alias, full_name, role, status }[]` (for avatar stacks)
- `active_channels_count` & `last_client_activity_at` per project
- Per-channel latest message snippet & unread count for the `[workId]` `Command Overview` preview.
