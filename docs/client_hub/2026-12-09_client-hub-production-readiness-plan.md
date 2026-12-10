# Client Hub Production Readiness Plan

**Status:** Accepted by the user; execution in progress.
**Branch / PR:** `redesign/client-hub-operations-workspace`, PR #145 (open, draft)
**Reviewed head:** `df084a3d5801ad52eeff5437a75ebc08799648c8`
**Design read:** ENERGY 1 / RHYTHM 2 / MOTION 1 — Marca Ubi editorial operations system, clear hierarchy, restrained motion, light numeric typography.

## Execution status (2026-12-10)

Implementation is on the stated branch and remains under verification. The portfolio register, project dossier, chat workspace, SLA queue, DLP register, audit ledger, loading/recovery states, and private-channel controls now have substantive implementation changes. The database migration and focused RLS scenarios are written; no cloud migration was applied.

Passed locally: TypeScript typecheck, focused ESLint, Sass compilation for the changed Client Hub stylesheets, Server Action boundary audit, focused chat pagination/scope and media tests (13 tests), and `git diff --check`.

Still pending: isolated PostgreSQL/Supabase migration replay and RLS/Realtime integration tests; authenticated visual/interaction review at the plan's responsive widths and 200% zoom; cloud migration application and role-based verification. `.env.local` points at the cloud Supabase database, so the write-heavy RLS suite was deliberately not run against it. Keep PR #145 draft until these gates are completed.

## Goal

Resolve the confirmed Client Hub UI, chat-state, privacy, data-integrity, scalability, and release issues from the December 9 audit. The target is an open PR with reproducible evidence for the code paths and a migration that is safe to roll out. Do not call cloud chat production-ready until the migration is applied to the intended Supabase project and authenticated flows are verified there.

This plan does not authorize applying a cloud migration or merging the PR. Keep PR #145 open for human review.

## Audit findings this plan covers

1. Chat composer drafts can cross channel boundaries after selection changes.
2. Stale snapshot, feed, thread, pagination, or realtime refresh results can be rendered under a different project/channel or restore data after revocation.
3. Project selection writes URL state twice; the second write can use the previous project ID.
4. Failed chat reads can be represented as successful empty states and may still advance a read cursor.
5. Private-channel membership replacement can re-add a concurrently revoked member from stale UI state.
6. Read cursors share rows with access grants; the financial-channel privilege guard can reject an administrator's read receipt.
7. Channel creation and membership changes do not reliably refresh the directory for other open sessions.
8. The current private-channel unread aggregate can count private activity without an explicit channel grant.
9. Portfolio unread calculation scans message history and fails at its 20,000-row ceiling.
10. A caller-controlled MIME mismatch in the signed-media GET path can delete an existing voice object.
11. Dossier mobile grid rules conflict; loading/error fallbacks still use retired styles; a project navigation E2E selector no longer matches the accessible label.
12. Database migration and application deployment need a backward-compatible Realtime rollout and authenticated integration evidence.

## Phase 0 — Preserve scope and establish the baseline

- Work only on `redesign/client-hub-operations-workspace` and PR #145. Do not rebase, merge, or remove unrelated local files.
- Record current schema migration state, branch head, relevant check results, and the exact app/database version used for each later test.
- Keep the approved light visual direction from `DESIGN.md`; do not solve functional defects with a broad visual regression or another cosmetic-only pass.
- Confirm the feature gates and expected roles before changing schema or UI: administrator, project sales manager, client primary, client stakeholder, employee, and freelancer.

**Exit:** a written baseline and test fixture matrix exist; no user or production database data has been changed.

## Phase 1 — Stop cross-channel and stale-state hazards

### 1.1 Scope chat state to the selected conversation

- Make `(workId, channelId)` the explicit identity for every channel feed, draft, quote, Drive-link draft, thread, and older-message page.
- Reset or remount the composer when that identity changes so an unsent private-channel draft cannot silently be sent to another channel. Any future draft persistence must retain the original channel scope and never retarget a draft.
- On project/channel switch, clear messages and thread state immediately, show a loading state, and only render a result whose captured request identity still matches the current selection.
- Add a monotonically increasing request generation or cancellation mechanism to snapshot, feed, thread, pagination, refresh, and realtime callbacks. Invalidate it on project change, channel change, unmount, and access revocation.
- Merge older pages only when both project and channel still match, and deduplicate by message ID.
- On access revocation, clear feed, quote, thread, composer draft, preview target, and pending older-page state before refreshing the authorized directory.

### 1.2 Make project URL selection atomic

- Replace separate project and channel writes with one operation that sets project, clears channel, and writes the URL once.
- Keep browser back/forward synchronized. Validate deep links against the authorized project/channel snapshot before rendering content.

### 1.3 Preserve failure as failure

- Use explicit states for loading, loaded-empty, loaded-with-data, and failed. Never infer empty from a failed action.
- If the preferred feed and fallback query both fail, return an error instead of a successful empty snapshot.
- Do not call `markHubChannelReadAction` until that channel's authorized feed loaded successfully.
- A failed channel-list request must disable create until capability and project state are confirmed. Show retry and distinguish this from a valid zero-channel project.

**Exit:** deterministic tests prove delayed responses cannot overwrite the current selection; switching private-to-public retains no draft or private message; failed reads neither show false empty state nor advance a read cursor.

## Phase 2 — Repair database integrity and authorization boundaries

### 2.1 Make private membership updates conflict-safe

- Add a monotonic membership revision (or equivalent server-owned version) for each managed private channel.
- The RPC locks the channel row, compares the caller's expected revision, and either applies the selection atomically or returns a typed conflict requiring refresh. A stale selection must never silently restore a revoked member.
- Keep audit logging in the same transaction as membership updates. Record actor, channel, revision transition, and non-sensitive counts; never store member names, credentials, or message text in audit metadata.
- Close direct authenticated table-write paths that bypass the RPC's validation, lock, and audit behavior. Preserve narrowly scoped read-cursor/preferences operations; do not grant general membership-table writes as a shortcut.
- Keep membership validation inside the database: active project membership, active profile, expiration, channel/project match, duplicate IDs, selection-size limit, and manager access where required.

### 2.2 Separate read receipts from access grants

- Introduce a dedicated channel-read-cursor relation keyed by channel and user, with RLS derived from current channel read access.
- Move read-marker reads/writes and unread calculations to this relation so marking a channel read cannot create or alter an access grant.
- Ensure administrators' financial-channel read receipts work without enrolling them as clients or weakening the financial-channel guard.
- Verify a removed member cannot recreate a grant by updating a cursor and that an old cursor never restores access.

### 2.3 Correct private activity notification scope

- Update the admin notification aggregate to count private channels only for users with an explicit current allow grant (except explicit, documented administrator access).
- Test absent grant, explicit allow, revoked grant, expired work membership, administrator access, and financial-only channels. Keep counts and previews under equivalent policy boundaries.

### 2.4 Make Realtime discovery safe and backward-compatible

- Keep old message event names active during rollout or emit compatible empty-payload invalidations alongside the new event until all clients have moved.
- Add a project-scoped, content-free directory invalidation for channel creation and membership changes. Clients refetch their own authorized list; do not broadcast identities or message content.
- Verify new members and existing sessions converge to the current directory, and revoked sessions remove channel state and lose feed access after invalidation.

**Exit:** migration replay, RLS checks, two-manager conflict test, read-cursor role tests, and two-session Realtime tests pass against a full isolated Supabase schema with real Realtime behavior.

## Phase 3 — Remove destructive media behavior and bound privacy exposure

- Remove object deletion from the authenticated GET/stream handler. A caller-supplied MIME mismatch returns an error and leaves stored bytes unchanged.
- Validate playback against the persisted voice-note record: work, channel, message, storage path, and stored MIME must agree. Do not trust a query-string MIME type as object truth.
- Keep authorization checks on every proxied stream/range request. For signed URLs, document and test their validity window; use the authenticated proxy where immediate revocation is required. Do not claim immediate revocation for an already-issued signed URL.
- Test that a valid upload is never deleted by GET, unauthorized users cannot stream or sign it, path traversal fails, invalid MIME fails safely, and revoked access cannot obtain a new URL.

**Exit:** security tests prove no read request can delete storage and define the maximum post-revocation playback window.

## Phase 4 — Replace unbounded portfolio scans with database aggregates

- Replace the service-role scan over all client messages with a bounded aggregate RPC returning only counts needed for the authorized portfolio, grouped by work/channel as required.
- Scope counts to current channel visibility, explicit private grants, archive/sample status, client sender roles, and the correct read cursor.
- Keep counts exact, distinguish zero from unavailable/error, and do not fetch message content for a metric.
- Inspect current schema and query plans before adding indexes. Validate small, large, and skewed portfolios, including more than 20,000 historical messages.
- Keep an explicit resource ceiling on project/query work, but do not fail the entire portfolio because message history grows.

**Exit:** aggregate matches a reference query over seeded data, is stable across paging/concurrent inserts, passes privacy tests, and stays available beyond the old row ceiling.

## Phase 5 — Fix responsive surfaces and recovery states

### 5.1 Dossier layout

- Remove the conflicting `commandGrid` / `dossierWorkGrid` cascade instead of adding another late override. Define one authoritative responsive grid per dossier section.
- On phones, milestones and conversations receive full width; seat, governance, and audit details follow in a readable sequence. At tablet/desktop, retain an intentional editorial hierarchy without restoring repeated generic metric cards.
- Verify long project titles, milestone names, status text, and actions at 320px and 375px; also 768px, 1024px, desktop, and 200% zoom.

### 5.2 Loading, error, and empty states

- Rebuild portfolio and dossier skeletons from the current hierarchy and remove references to retired style classes.
- Give data-error states a retry action where safe, preserve a redacted reference ID for support, and use the shared design system rather than inline styles.
- Verify true empty data, missing schema, authorization denial, network failure, and retry recovery independently.

### 5.3 Accessibility and design acceptance

- Preserve `DESIGN.md` tokens; use Helvetica Neue Light for appropriate tabular figures, with Graphik/Circular roles intact.
- Ensure interactive targets are at least 44px where applicable; keyboard/focus states are visible; dialogs restore and trap focus; labels remain legible; reduced motion is respected.
- Pair status colors with text. Verify text contrast at 4.5:1 and important control boundaries/focus at 3:1.
- Review the full portfolio, dossier overview, milestones, governance, audit, empty/populated chat, channel creation, private access editor, loading, and error states—not only the first viewport.

**Exit:** responsive/accessibility checklist passes and screenshots are reviewed at all specified widths. Sass compilation alone is not visual approval.

## Phase 6 — Restore automated coverage and verify edge cases

### Unit/component coverage

- Fix the navigation E2E selector contract; use a stable accessible name or test ID that matches the rendered link.
- Add deterministic tests for scoped state, stale request generations, project URL synchronization, conflict responses, retry/loading/empty distinctions, and read-cursor sequencing.
- Add focused server-action/RPC contract tests for malformed IDs, validation limits, duplicate/reserved names, expired/inactive members, inaccessible projects, missing migration, and unexpected database errors.

### Isolated Supabase integration matrix

- Replay the migration chain into a disposable full-schema Supabase environment; do not substitute table stubs for Realtime or triggers.
- Seed separate administrator, project manager, client primary, client stakeholder, employee, and freelancer accounts across at least two projects.
- Verify project-wide, internal, and selected-member channels; duplicate/reserved slug; empty and maximum selections; inactive/expired member; archived project/channel; unauthorized manager; financial channel; and direct RPC invocation.
- Test concurrent managers: A revokes member X while B submits an older selection. B must get a conflict and X must remain revoked.
- Revoke access while feed, pagination, thread, or media requests are in flight. No stale content may remain rendered, and subsequent server reads/writes must fail.
- Test two sessions for create, grant, revoke, unread update, and directory convergence. Confirm ungranted managers cannot see private-channel counts.
- Verify MIME mismatch cannot delete media and that unauthorized and expired signed-URL behavior is bounded.

### Required checks

- `npm run typecheck`
- Focused ESLint for every changed TS/TSX file
- Sass compilation for every changed module stylesheet
- `npm run test:boundaries`
- Focused unit/component tests and the navigation E2E test against isolated seeded data
- Database migration replay, RLS/RPC integration tests, and `git diff --check`
- Review CI and Vercel results; a successful deployment alone does not satisfy interaction/security gates.
- If the user performs the local visual check, record the exact build/commit and screens reviewed rather than claiming agent browser verification.

**Exit:** every blocker has a regression test or a documented external verification step; no test is silently skipped and no error is swallowed.

## Phase 7 — Cloud rollout and PR readiness

1. Confirm the intended Supabase project and compare its migration ledger/schema with the checked-in migration chain. Do not infer the production target from local configuration.
2. Review the migration for forward-only behavior and compatibility. Preserve old Realtime event names through the transition. Do not roll back to an older access predicate after private data exists; use a forward fix and feature gate.
3. Apply the migration only through the approved project workflow and record environment, version, and result. This plan does not apply it.
4. Enable private-channel management only after schema presence and RPC grants are verified. Run authenticated role-based checks for create, list, conflict, revocation, read cursor, and Realtime update.
5. Verify the exact PR head in preview, review responsive screenshots, rerun required checks, update the delivery register, and mark PR #145 ready for human review only after all gates pass.
6. Keep PR #145 open; never merge it automatically.

## Acceptance criteria

- No draft, message, preview, or thread crosses project/channel scope.
- No stale async result restores revoked data or overwrites a newer selection.
- A stale membership update cannot restore revoked access; privileged grant changes are audited.
- Read receipts do not grant access and work for authorized financial-channel administrators.
- Channel changes converge across sessions without exposing private metadata.
- Read requests never delete media; signed URL behavior has a documented, tested revocation bound.
- Portfolio counts remain correct and available beyond 20,000 historical messages.
- Dossier reflows at 320px without collapsed columns or horizontal page overflow; loading/error/empty states match the redesigned hierarchy.
- Navigation, role, RLS, migration, concurrency, error-path, accessibility, and UI checks pass.
- Cloud migration and authenticated verification are recorded; without that evidence, cloud readiness remains pending.

## Scope of the planning turn (2026-12-09)

No source code was changed, no migration was applied, no dev server was inspected, no PR state was changed, and no commit was created from this plan. Implementation should start after the user accepts the plan under the repository's plan-first rule.
