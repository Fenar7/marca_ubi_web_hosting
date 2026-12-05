# Marca Ubi Client Hub — V5 Slack / ClickUp Chat & Full-Responsive Redesign Plan

**Status:** Audit & Architecture Complete — Awaiting User Approval (`proceed` to implement)

---

## 1. Root Causes Verified (From Screenshots & CSS Inspection)

1. **Right-Edge Horizontal Overflow & Header Clipping (`Screenshot 2026-12-04 213010.png` & `213023.png`)**:
   - `admin-shell.module.scss`: `.layoutRoot` uses `overflow-x: clip`, `.mainViewport` lacks `max-width: calc(100% - var(--sidebar-width, 240px)); overflow-x: hidden;`, `.contentContainer` lacks `overflow-x: hidden;`, and `AdminHeader.module.scss` `.executiveToolbar` lacks `min-width: 0; max-width: 100%;`.
   - `LiveChatMirrorTab.module.scss`: `.splitShell` (`L3`) and `.splitShellLocked` (`L13`) use `1fr` (`minmax(auto, 1fr)`) instead of `minmax(0, 1fr)`, and `.feedBody` lacks `min-width: 0`.
   - `HubMessageFeed.module.scss`: `.textInput` (`min-width: 220px`) + `.driveInput` (`min-width: 200px`) = `428px` inside a `420px` chat pane, bursting the entire grid past `100%` viewport width; `.feedWrapper`, `.messagesArea`, `.composerDock`, `.composerForm` lack `min-width: 0`.
   - `ClientHubDetailClient.tsx` & `ClientHubDetail.module.scss`: `role="tabpanel"` wrapper lacks `min-width: 0; width: 100%`; `.selectInput` lacks `max-width: 100%; min-width: 0`; `.channelPreviewRow` & `.avatarSeatRow` lack `flex-wrap: wrap; min-width: 0`.
2. **Duplicate `#general #general` Channel Labels (`ClientHubDetailClient.tsx:992-995`)**:
   - `hub_channels.name` already starts with `#` (`#general`, `#design`), so rendering `#{ch.slug}` next to `{ch.name}` duplicated them.
3. **Triple-Sidebar Crowding in `Live Chat & Channels`**:
   - `240px` CRM Sidebar + `280px` Left Project Rail + `260px` Project Channels Rail = `780px` of sidebars on `1280px–1440px` laptops.
4. **Boxy Message Cards & Cramped Composer**:
   - `HubMessageItem.tsx` rendered bordered cards with 4 always-visible emoji circles + 4 text action buttons on every message.
   - `HubMessageFeed.tsx` used a 1-row `<input>` + always-visible Drive URL `<input>` instead of a Slack/ClickUp multi-line composer.

---

## 2. V5 Redesign Architecture (Slack + ClickUp Craft + 100% Responsive `320px`–`1920px`)

### A. Shell & Global Overflow Containment (`admin-shell.module.scss`, `AdminHeader.module.scss`, `AdminBreadcrumbs.module.scss`)
- Add `max-width: calc(100% - var(--sidebar-width, 240px)); overflow-x: hidden;` to `.mainViewport` (`100%` below `1024px`) and `overflow-x: hidden;` to `.contentContainer`.
- Add `min-width: 0; width: 100%; max-width: 100%;` to `AdminHeader` `.executiveToolbar` and `min-width: 0; overflow: hidden;` with ellipsis truncation on `AdminBreadcrumbs` `.breadcrumbList` so `Search workspace` and the Notification Bell **never** clip off-screen.

### B. Slack-Style Message Feed & Hover Toolbar (`HubMessageItem.tsx/.module.scss`, `HubMessageFeed.tsx/.module.scss`, `HubRightDrawer.tsx/.module.scss`)
1. **Borderless Slack Message Rows**:
   - Replace boxy `.card` borders with flat `8px 18px` message rows (`hover: #fafaf9`) featuring a **`36px × 36px` rounded-square author monogram avatar** (`#111111` agency, `#4338ca` client, `#065f46` PM) + **inline Author + Role Badge + Tabular Timestamp** + crisp `14px` prose + Drive/Voice attachments.
   - Compact grouping for consecutive messages from the same author within 5 minutes.
2. **Conditional Pill Reactions & Hover/Focus Floating Toolbar**:
   - Render reaction pills **only when `count > 0`**.
   - Show an inline `N replies · View thread →` link when `reply_count > 0`.
   - Move `React` (4-emoji quick picker), `Reply in Thread`, `Quote`, `Edit`, `Delete` into a floating **hover / `:focus-within` toolbar** (`top: -14px; right: 16px`), with a compact `⋯` / inline action trigger on touch/mobile (`<= 768px`).
3. **Slack / ClickUp Unified Multi-Line Composer (Shared in Feed & Thread Drawer)**:
   - Single bordered composer container (`border: 1px solid #d4d4cf; border-radius: 10px; width: 100%; min-width: 0;`) with:
     - Top slot: Quoted message strip + DLP banner + **collapsible Google Drive URL input** (toggled via `+ Attach Drive Link`, auto-shown when non-empty).
     - Middle slot: Auto-growing multi-line `<textarea>` (`Enter` sends, `Shift+Enter` newline, `min-width: 0`).
     - Bottom bar (`flex-wrap: wrap`): Left (`+ Drive Link` toggle, compact `VoiceRecorderComposer`, `DLP Protected` pill hidden `< 640px`) + Right (`Send` or `Intervene as Manager`). Zero horizontal overflow down to `320px`!

### C. ClickUp-Style Project Console & Double-Sidebar Elimination (`/admin/client-hub/[workId]` & `LiveChatMirrorTab`)
1. **Responsive Left Project Rail (`ClientHubDetail.module.scss` & `ClientHubDetailClient.tsx`)**:
   - Slim Left Project Rail from `280px` to **`240px`** on desktop (`>= 1100px`), collapsing into a clean top Project Switcher + horizontal scrollable pill nav below `1100px` (`< 1100px`).
   - Add `min-width: 0; width: 100%;` on `.tabpanel` wrapper, `.commandGrid`, `.flatList`, `.channelPreviewRow`, `.avatarSeatRow`, `.selectInput` (`max-width: 100%`), and `.bannerCard`.
2. **Eliminate Triple-Sidebar Squeeze in `Live Chat & Channels`**:
   - Use `grid-template-columns: 220px minmax(0, 1fr)` on `.splitShellLocked` (collapsing to a single-pane channel picker + `← Channels` bar below `960px`, and auto-collapsing the channel rail when `HubRightDrawer` opens between `1024px–1360px`).
   - Replace `1fr` with `minmax(0, 1fr)` on `.splitShell` and add `min-width: 0` on `.leftPane`, `.rightPane`, `.feedBody`, `.chatHeaderLeft > div`.
   - Use viewport-adaptive height (`height: calc(100dvh - 220px); min-height: 460px;`) to eliminate double vertical scrollbars.
3. **Dense, Clean `Command Overview`**:
   - Fix `#general #general` -> show `#{ch.slug}` + clean semantic enclave tag (`Client & Team`, `Internal Only`, `Executive Financials`) in compact `52px` rows (with a clean 2-column mini-grid for channels on wide screens or compact single-line rows).

### D. Full Responsive Polish Across `/admin/client-hub` Tabs (`320px`–`1920px`)
- `ProjectHubsTab`, `SlaEscalationsTab`, `DlpComplianceTab`, and `AuditLogTab`: ensure all `<select>` / `<input>` have `min-width: 0; max-width: 100%`, scrollable horizontal tab/filter strips on `< 640px`, and mobile `.mobileList` cards on `DlpComplianceTab`'s Whitelisted Patterns table (`<= 960px`) so zero tables ever force horizontal scroll on mobile/tablet.
