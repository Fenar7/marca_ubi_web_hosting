# Client Hub redesign and channel management delivery

## Scope

This delivery updates the open Client Hub PR #145 on `redesign/client-hub-operations-workspace`. It responds to two confirmed gaps: the portfolio and project dossier retained the visual grammar the user had rejected, and Live Chat had no channel creation or channel-level access management. The reported cloud error also confirmed that `hub_channels.is_private` was missing from the active database schema.

## Product and design decisions

- The portfolio lead is now an asymmetric live-portal status rail with three compact source-labeled operational facts. It no longer uses four equal metric cards, fake sparklines, or progress bars.
- Projects are an editorial queue organized around project identity, delivery, access, client progress and activity. Progress is a number without a decorative meter. The list uses list semantics; the separate Cards view remains available.
- The project dossier leads with the next outstanding delivery and a factual metric ledger. Milestones are shown as a simple ordered ledger with explicit status. The repeated four-card summary and segmented progress meter were removed.
- At widths up to 850px, the dossier command layout becomes one column. Existing mobile navigation and project/channel selection remain in place.
- Live Chat exposes creation for project-wide, internal and private project channels to admins and the assigned project manager. Private channel membership is managed separately; the UI checks project-scoped capability before exposing controls, and all write actions repeat authorization on the server/database.
- Design tokens remain Marca Ubi editorial light: white, warm stone, near-black, crimson, with status colors reserved for their semantic meanings. The redesign does not introduce a black KPI tile, equal KPI-card row, fake charts, or progress bars.

## Access and message integrity

Migration `20261208000001_hub_private_channel_management.sql` adds the private-channel flag, enforces immutable channel privacy after creation, validates project membership and manager authority, caps selection at 200 active project members, and atomically creates channels and private grants. Private channel reads require an explicit allow grant. Read receipts and message writes serialize against channel changes.

Message insertion and any attached Drive metadata, voice metadata, DLP incident and audit event go through a service-role-only database gateway. The gateway locks the channel and rechecks the caller’s write authorization. Manager interventions use an atomic operation and DLP scan. Realtime broadcasts carry empty invalidation payloads; clients reload message data through the authenticated, RLS-checked server actions. Channel access changes trigger a client-side access recheck and clear local conversation state on denial. This does not forcibly disconnect an already joined Realtime socket at the server; do not describe it as immediate socket eviction.

Voice playback responses use `Cache-Control: private, no-store, max-age=0`. The optional JSON playback mode still returns a signed bearer URL for compatibility, now limited to 30 seconds and not cached. The normal application player uses the authenticated streaming route.

## Migration and release requirements

The migration is part of the PR and has not been applied to the cloud database. Until it is deployed, the chat snapshot and management actions must show an actionable migration-pending error instead of the raw missing-column failure. Do not claim the live cloud feature is fixed until the migration has been applied and channel creation, private access changes, and subsequent read denial have been checked against that database.

The PR must remain OPEN for human review. No remote migration, deployment, merge, or data mutation was performed.

## Verification record

- Focused ESLint passed for the changed application, action, and media-route files.
- Server Action boundary gate passed: 22 modules audited, 107 valid actions, no boundary violations.
- `npm run typecheck` passed; focused Client Hub message, realtime RLS, media-security, and pagination tests passed (17 tests).
- Backend engineer’s isolated PostgreSQL smoke checks passed for atomic message/attachment writes, rollback, duplicate nonce behavior, DLP audit behavior, manager-intervention authorization and grants. These checks used a minimal schema plus a Realtime stub, not the complete project schema.
- Independent UX review confirmed the revised portfolio/dossier hierarchy no longer follows the rejected four-card/progress-meter layout. It also verified the mobile stack rule and project-scoped channel permission gate in source.
- `npm run build` with Turbopack failed after worker memory exhaustion. A sequential isolated webpack build (`NEXT_DIST_DIR=.next-client-hub-build`, 1.5 GB Node heap) also failed at about 1.2 GB heap with `Next.js build worker exited with code: 134`. These are not passing build results. Re-run the production build on a machine with more free memory before approval.
- Authenticated browser screenshots and end-to-end interaction checks remain outstanding because no browser automation session was available. Review desktop and 320px/375px/390px layouts, keyboard dialog behavior, project switching, channel creation, member revocation, and unauthorized-user behavior before calling the PR approval-ready.

## Next verification steps

1. Finish `npm run typecheck` and rerun it after any subsequent edits.
2. Run the production build alone, after typecheck, and record its result.
3. Apply the migration to an isolated test database and run authenticated admin, assigned-manager, non-manager sales-manager, employee and client cases.
4. Exercise public/internal/private channel creation, member grant/revoke, stale message nonce retry, attachment rollback, DLP handling, realtime refresh, and mobile/keyboard states in a browser.
5. Update this register and `docs/context/context.md` with the verified commit and PR state; keep PR #145 open.
