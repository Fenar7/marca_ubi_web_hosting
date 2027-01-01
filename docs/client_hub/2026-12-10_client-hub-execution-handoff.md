# Client Hub Execution Handoff — 2026-12-10

## Branch and delivery state

- Branch: `redesign/client-hub-operations-workspace`
- PR: [#145 — Redesign Client Hub operations workspace](https://github.com/Fenar7/marca_ubi_web_hosting/pull/145)
- PR state: open and draft; do not merge.
- The worktree includes a pre-existing unrelated untracked `NUL` file. Do not stage it.
- Cloud Supabase was not modified. The new migration remains a release prerequisite.

## Implemented in this pass

- Reworked the portfolio into an operational register with live-access summary, project register and delivery-stage grouping; aligned list and stage markup with responsive styles.
- Rebuilt the project overview around a next-delivery brief, numbered milestone sequence, and operational activity signals. Replaced dossier loading and failure fallbacks with the same hierarchy.
- Redesigned SLA Escalations as a deadline-led queue, DLP as an incident/whitelist register, Audit as a scoped event ledger, and Live Chat as a channel directory plus conversation workspace. Added mobile layouts, error/retry/empty states, keyboard focus, and 44px controls.
- Isolated chat feeds/composers by project, channel, actor, and thread. Stale requests are retired on scope change; failed feed reads remain errors; successful reads alone advance the channel cursor. Channel creation and private membership changes use server-side authorization and optimistic membership revisions.
- Added `20261209000001_hub_channel_integrity.sql`: separate read cursors, direct grant-table write restrictions, serialized membership updates, role-scoped roster and unread RPCs, and content-free project/channel invalidations. The media GET path now validates persisted metadata and never deletes objects.
- Updated regression tests and the project navigation E2E selector contract.

## Local verification

- `npm run typecheck` — passed.
- Focused ESLint across changed TypeScript/TSX — passed; only the existing stale Browserslist data warning appeared.
- Dart Sass compilation — passed for nine Client Hub stylesheets.
- `npm run test:boundaries` — passed (22 Server Action files, 107 async actions).
- Focused unit tests for chat scope/pagination and media security — 13 passed.
- `git diff --check` — passed.
- No build, development server, browser inspection, or E2E run was performed, as directed.

## Release blockers and limits

- Do not run `npm run test:rls` with the current `.env.local`: `DATABASE_URL` points at the cloud Supabase database, and the fixture writes users, projects, memberships, and messages. The RLS test was not run.
- The isolated Supabase/PostgreSQL migration replay, real Realtime role tests, and concurrency tests are not verified.
- Migration `20261209000001_hub_channel_integrity.sql` is not applied to cloud. Live channel-management behavior against cloud remains unverified.
- Authenticated browser and visual review at 320, 375, 768, 1024, 1440, 1920 CSS pixels and 200% zoom remain pending. No visual approval is claimed.
- Keep PR #145 in draft until the isolated database tests, deployment migration, authenticated role verification, and user visual review are recorded.
