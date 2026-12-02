# Client Hub Sprint 4: Editorial Client Portal, Hybrid Channels & Private Realtime

## Summary
Implements Sprint 4 of `docs/client_hub/marca_ubi_client_hub_master_prd.md` on `client-hub-sprint-4/client-portal-hybrid-chat` targeting `client-hub`:

1. **Hybrid Messaging Server Actions (`src/app/actions/client-hub-messaging.ts`)**
   - `sendHubMessageAction`: Strict `client_nonce` idempotency, single-level thread depth enforcement, quoted reply validation, and Google Drive attachment normalization.
   - `editOrSoftDeleteHubMessageAction`: 15-minute edit window lock (`EDIT_WINDOW_EXPIRED`), permanent `dlp_flagged` compliance lock (`DLP_LOCKED`), and immutable `hub_message_revisions` history.
   - `toggleReactionAction`: Allowlisted emoji reaction toggling.
   - `reclassifyChannelAction`: Super-Admin-only visibility reclassification (`public_project`, `team_internal`, `super_admin_client_only`) emitting `channel_reclassified` Private Broadcast on `hub:project:{workId}` (EC #13).
   - `createMonitoredDirectThreadAction` & `interveneAsManagerAction`: Project-scoped `direct_monitored` threads rejecting cross-project DMs (EC #14), with transparent `system_event` oversight banners (EC #18).
   - `loadHubChannelFeedAction` & `loadHubThreadRepliesAction`: `LIMIT 50` keyset pagination via `get_hub_channel_feed`.

2. **Private Realtime & Portal Index (`src/app/hub/lib/useHubRealtime.ts`, `src/app/hub/page.tsx`)**
   - Strictly caps subscriptions at **2 Private Broadcast topics per tab** (`hub:project:{workId}` + active `hub:channel:{channelId}`) with `config: { private: true }`, zero `postgres_changes`, zero keystroke `presence`, and instant eviction on `access_revoked` / `channel_reclassified` (EC #9, #13, #31).

3. **3-Pane Editorial Luxury Client Portal (`src/app/hub/[projectCode]/`)**
   - `280px` Left Rail (`HubLeftRail.tsx`) | fluid Stage (`HubMessageFeed.tsx`, `HubMessageItem.tsx`, `HubMilestonesView.tsx`) | `380px` Right Thread Drawer (`HubRightDrawer.tsx`) with mobile/tablet drawers (`>= 44px` tap targets), permanent **`Monitored by Project Manager · Quality & Audit Protected`** header on `direct_monitored` channels, and **`Approve Deliverable` / `Request Revision`** sign-off workflow.

## Verification Evidence
- `npx tsx scripts/verify-hub-sprint-4.ts` (`tsc --noEmit`, `eslint --max-warnings=0`, `npm run test:boundaries`, static zero-slop/security scan, 16/16 unit & RLS tests) — **PASSED**
- `npm run build` (55/55 static pages, dynamic `/hub` and `/hub/[projectCode]`) — **PASSED**
