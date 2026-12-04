# Client Hub & Client Portal — Full Visual & Color Redesign Plan (`v6.0` — Xorba + Conceptzilla Standard)

> **Scope**: `/admin/client-hub`, `/admin/client-hub/[workId]`, and `/hub/[projectCode]` (in `C:\Fenar\Marca Ubi\Web_Works\marca_ubi_web_hosting`).  
> **Status**: **PLAN ONLY — Awaiting User Approval** (No code modified yet per `AGENTS.md`).

---

## 1. Root-Cause Diagnosis: Why the Current UI Looks Broken & Dated

Comparing our current screenshot (`uploaded_media_0_1796406179773.jpg`) directly against your two references (**Conceptzilla** and **Xorba**):

1. **Jarring Floating Black Slab (`#181920`) Inside a Stark White Page**:
   - In `ClientHubDetail.module.scss` (`.leftRail`) and `HubLeftRail.module.scss` (`.rail`), we put a dark `#181920` rounded rectangle (`border-radius: 14px`) floating inside a `#ffffff` shell.
   - **Both Conceptzilla and Xorba use a calm, full-height, integrated light rail (`#F5F6F8` / `#F6F6F4`) separated by a crisp `1px solid #E6E7EC` hairline** — never a floating black box.
2. **Monochrome Black `#111111` Pills & Buttons Everywhere**:
   - `AuditLogTab.module.scss` (`.pillBtnActive`), `ProjectHubsTab.module.scss` (`.filterBtnActive`, `.actionBtnPrimary`), and legacy pills render solid `#111111` black rectangles with white text. It looks sterile and dated.
   - **Reference Pattern**: Underline view tabs (`2px solid` accent bottom border) for primary view switching, and **soft-tinted pills / segmented tracks** for secondary filters.
3. **Zero Surface Layering (Flat Stark White `#FFFFFF` Stage)**:
   - On `/admin/client-hub/[workId]` (`Audit Trail`, `Milestones`, `Users`, `Escalations`), content sits directly on bare white space with zero grouped containers.
   - **Reference Pattern (Xorba)**: Subtle `#F4F5F8` canvas, crisp `#FFFFFF` grouped accordion/card containers (`border-radius: 12px`, `1px solid #E6E7EC`), and `#F8F9FB` group header bars.
4. **No Cohesive Color System or Data-Density Micro-Visuals**:
   - Missing Xorba's **colored 22px rounded-square space/channel icons** (Violet, Emerald, Amber, Sky, Rose) and **dot-prefixed soft-tinted status pills**.
   - Missing Conceptzilla's **connected 4-column KPI strip with inline SVG sparklines**, **10-bar discrete score/health meter**, and **soft-tinted secondary CTAs**.

---

## 2. The New Color & Token System (`hub-tokens.scss`)

We will replace the harsh `#181920` dark-rail + `#111111` monochrome tokens in `src/app/hub/styles/hub-tokens.scss` with a **layered light-mode workspace palette**:

### A. Surfaces & Borders (3-Tier Light Elevation)
| Token | Value | Usage |
| :--- | :--- | :--- |
| `--ch-canvas` | `#F4F5F8` | Main workspace stage background (calm cool-neutral) |
| `--ch-rail-bg` | `#F6F7FA` | Integrated full-height workspace/channel rail (replaces `#181920`) |
| `--ch-surface` | `#FFFFFF` | Elevated cards, grouped accordion containers, tables, modals |
| `--ch-surface-subtle` | `#F8F9FC` | Table header rows, accordion group headers, search pill fill |
| `--ch-surface-hover` | `#F1F3F8` | Row hover & rail item hover |
| `--ch-border` | `#E6E7EC` | Primary hairline border (cards, dividers, rail separator) |
| `--ch-border-strong` | `#D2D5DF` | Input/select/button borders |

### B. Typography & Ink
| Token | Value | Usage |
| :--- | :--- | :--- |
| `--ch-ink` | `#111827` | Primary headings, active tab labels, metric values |
| `--ch-ink-secondary` | `#4B5563` | Body copy, secondary labels |
| `--ch-ink-muted` | `#6B7280` | Table column headers, timestamps, inactive tab labels |

### C. Signature Workspace Accent + Semantic Tinted Pills
> **Primary Accent Choice**: **Royal Indigo-Violet (`#5B46F6`)** (Xorba aesthetic) — crisp, modern, and distinct from generic `#2563eb` blue. *(Note: If you prefer Conceptzilla's **Warm Coral-Orange `#EB5E28`** as the primary accent instead of `#5B46F6`, we can swap `--ch-accent` in 1 line before building!)*  
> **Marca Ubi Crimson (`#EA002A`)** is reserved strictly for critical SLA breaches, Kill Switch, and urgent DLP blocks.

| Semantic Role | Solid / Text | Soft Tint BG | Border | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Primary Accent** | `#5B46F6` | `#EEF2FF` | `#C7D2FE` | Active underline tabs, primary CTA (`+ Provision Hub`, `+ Invite Seat`), active channel dot |
| **Emerald (Live / Complete)** | `#047857` | `#ECFDF5` | `#A7F3D0` | `LIVE` portal pill, `Completed` milestones, positive trend deltas |
| **Sky (Review / Info)** | `#0369A1` | `#F0F9FF` | `#BAE6FD` | `Under Review` status, `#design` / `#development` channel icon |
| **Amber (Planning / Pending)** | `#B45309` | `#FFFBEB` | `#FDE68A` | `Pending` / `Planning` / `Flag Only`, `#internal-ops` icon |
| **Crimson (Alert / Breach)** | `#B91C1C` | `#FEF2F2` | `#FECACA` | `Hard Redact`, `SLA Breach`, `Kill Switch` |
| **Violet (Admin / Internal)** | `#6D28D9` | `#F5F3FF` | `#DDD6FE` | `PM` / `Super Admin` role pills, `#general` icon |

---

## 3. Page-by-Page Redesign Blueprint

### Surface 1: `/admin/client-hub` (Portfolio Index — Conceptzilla + Xorba Hybrid)
Files: `ClientHubShell.tsx`, `ClientHub.module.scss`, `ProjectHubsTab.tsx`, `ProjectHubsTab.module.scss`
1. **Unified Header + Soft-Tinted / Primary Action Buttons**:
   - Page title (`Client Hub`) + live portfolio count pill (`e.g. 12 Portals`).
   - Right actions: soft-tinted secondary button (`View Audit Trail`) + primary `#5B46F6` CTA (`+ Provision Hub`).
2. **Connected 4-Column KPI Strip with Inline SVG Sparklines (Conceptzilla Pattern)**:
   - Single `#FFFFFF` elevated strip with `1px solid #E6E7EC` vertical dividers (4 cells: `Active Portals`, `Provisioned Seats`, `Unread Channels`, `SLA & DLP Queue`).
   - Each cell displays: muted label, large `tabular-nums` value, green/red trend pill, and a **crisp inline SVG sparkline** on the right.
3. **Underline View Tabs + Compact Toolbar**:
   - Replace solid `#111111` tab buttons with clean **underline tabs** (`border-bottom: 2px solid #5B46F6` on active).
   - Compact toolbar inside the white workspace card: `#F8F9FC` search pill, soft-tinted filter pills, and segmented Table/Card view switcher.
4. **High-Craft Portfolio Table (`ProjectHubsTab`)**:
   - `#F8F9FC` header row (`11.5px` uppercase tracked `#6B7280`).
   - Colored `32px` rounded-square Space Monogram badge per project (`#5B46F6`, `#059669`, `#EA580C`, `#0284C7`, `#D97706`).
   - **10-Bar Discrete Progress / Health Meter** (Conceptzilla style: 10 crisp `3px × 14px` vertical bars colored Emerald/Amber/Gray + `tabular-nums` percentage).
   - Dot-prefixed soft-tinted status & DLP pills (`● LIVE`, `● Hard Redact`, `● Flag Only`).
   - Soft-tinted row actions (`Open Workspace →`, `Portal ↗`) + dark floating bulk-action bar when rows are selected.

---

### Surface 2: `/admin/client-hub/[workId]` (Dedicated Project Console — Xorba Pattern)
Files: `ClientHubDetailClient.tsx`, `ClientHubDetail.module.scss`, `AuditLogTab.tsx`, `AuditLogTab.module.scss`, `DlpComplianceTab.tsx`, `SlaEscalationsTab.tsx`, `LiveChatMirrorTab.tsx`
1. **Integrated Light Left Rail (`240px`, `#F6F7FA`, `1px solid #E6E7EC` right border)**:
   - **No floating black rectangle.** Seamless full-height light rail inside the console shell.
   - Compact `#FFFFFF` project identity card at top (`[PRJ-1067]`, `● LIVE` emerald pill, project title, `10-bar` delivery meter).
   - **Workspace Sections** (`Overview`, `Users & Passwords`, `Milestones & Sign-Offs`, `Escalations & DLP`, `Audit Trail`) with `22px` colored rounded-square icons and crisp `#FFFFFF` active card state (`box-shadow: 0 1px 3px rgba(16,24,40,0.06)` + `#5B46F6` left indicator).
   - **Channels Tree** (`#general`, `#development`, `#internal-ops`, `#financials`, `#design`) with **colored icon badges** (Indigo, Sky, Amber, Emerald, Violet) and unread count pills.
   - Quick footer links (`Open Client Portal ↗`, `View in Works →`) styled as clean `#FFFFFF` hairline buttons.
2. **Unified Top Detail Header Bar + Underline Sub-Navigation**:
   - Top bar across the main stage: Project Title + Subtitle (`Primary: Rahim Sterling · Stage: Development`), utility pill buttons (`Manage Seats`, `Kill Switch`), and primary `#5B46F6` CTA (`+ Invite User` / `Open Portal ↗`).
   - Underline view tabs synced with the rail (`Overview`, `Users`, `Milestones`, `Escalations & DLP`, `Audit Trail`, `Live Chat`).
3. **Grouped Collapsible Accordion / Card Containers (Fixing the Bare White Audit & Detail Screens)**:
   - **`Audit Trail` (`AuditLogTab`)**: Replace the monochrome black `All Events` pill & bare table with **underline / soft-tinted filter tabs**, a `#F8F9FC` toolbar, and **grouped card containers** (`1px solid #E6E7EC`, `border-radius: 12px`, `#F8F9FC` section header with event count & date range) + colored event pills (`● hub_enabled` emerald, `● dlp_blocked` crimson, `● seat_created` indigo) and monospace metadata chips.
   - **`Milestones & Sign-Offs`**: Grouped collapsible phase cards (Xorba style) with `#F8F9FC` phase headers (`Start Date`, `Target Date`, completion count) and dot-prefixed status pills (`● Completed`, `● In Progress`, `● Under Review`, `● Pending`).
   - **`Users & Passwords`**: Grouped cards separating **Client Portal Seats** and **Assigned Agency Team**, with colored role pills, status dots, and soft-tinted `Reset Password` / `Revoke` buttons.
   - **`Escalations & DLP`**: Grouped SLA breach & DLP pattern cards with colored severity pills and soft-tinted `Resolve` / `Add Pattern` actions.

---

### Surface 3: `/hub/[projectCode]` (External Client Portal — Matching Xorba + Slack Light Workspace)
Files: `HubWorkspaceClient.tsx`, `HubWorkspaceClient.module.scss`, `HubLeftRail.tsx`, `HubLeftRail.module.scss`, `HubMessageItem.module.scss`, `HubMessageFeed.module.scss`, `HubRightDrawer.module.scss`
1. **Integrated Light Rail (`#F6F7FA`)**: Replaces `#181920` dark rail with the exact same calm light rail, `#FFFFFF` project summary card, colored `22px` channel icon badges, and `#FFFFFF` active channel card.
2. **Unified Stage Header**: Clean `#FFFFFF` header with underline view tabs (`Messages`, `Milestones`, `Escalations`), 10-bar progress meter, and channel enclave badge.
3. **Crisp Light Slack Stream & Composer**: White `#FFFFFF` message stage inside `#F4F5F8` canvas, role-colored `36px` monogram avatars, soft-tinted reaction & thread pills, and `#5B46F6` primary Send button in the unified multi-line composer.

---

## 4. Verification Plan (Post-Approval)
1. `npx tsc --noEmit`, `npx eslint`, and `npm run build` on `C:\Fenar\Marca Ubi\Web_Works\marca_ubi_web_hosting`.
2. Live Playwright screenshot audit at `1440px` and `375px` across `/admin/client-hub`, `/admin/client-hub/[workId]` (`Overview`, `Audit Trail`, `Milestones`, `Chat`), and `/hub/[projectCode]` — visually confirming zero floating black slabs, cohesive colors, `scrollW === innerW`, and `0` console/page errors.
3. Update `graphify update .` and push to PR #144 (`OPEN`, never merged).
