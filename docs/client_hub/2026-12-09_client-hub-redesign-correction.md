# Client Hub Redesign Correction — 2026-12-09

## Scope

This register supersedes earlier visual-completion claims for PR #145. The change replaces the portfolio and project workspaces' repeated card-and-progress-meter hierarchy with a portfolio ledger, project register, project delivery sequence, and a conversation desk. It also makes private-channel membership controls discoverable in the conversation workspace.

## Implemented

- Portfolio: the live-portal figure is the lead measure; seats, unread messages, and open reviews are a compact ruled register. The primary project view is a searchable, filterable register with separate delivery, access, progress, activity, and action fields. A compact overview view remains available.
- Navigation: portfolio sections are a desktop workspace rail that becomes a horizontally scrollable section selector on narrow screens.
- Project dossier: project context and actions sit in a restrained page header. The overview leads with the next delivery and a four-value metric ledger. Milestones are presented as a numbered delivery sequence. Governance, chat, and audit sections retain their specific tasks but use flat ruled surfaces rather than nested generic cards.
- Conversation desk: project context, channel directory, selected conversation, thread drawer, and client-portal link are in one view. Authorized managers can create project-wide, internal, or selected-member channels and manage private-channel access. The membership modal handles loading, failure, saving, keyboard focus, Escape, and selection constraints.
- Access control: management and message operations remain server-side guarded. The SQL migration adds the privacy column and access rules, serializes membership changes against reads/writes, and records channel-management audit events.
- Database mismatch: the UI identifies the exact missing migration (`20261208000001_hub_private_channel_management.sql`), offers retry, and disables unsupported channel mutations until the schema is present. Garbled punctuation in the conversation UI was corrected.

## Verification

- `npm run typecheck` — passed.
- Focused ESLint for the changed React and Server Action files — passed.
- Dart Sass compilation for all seven changed Client Hub stylesheets — passed.
- `npm run test:boundaries` — passed (22 Server Action files, 107 valid async actions, zero violations).
- `npx tsx --test tests/unit/client-hub-pagination.test.ts` — passed (7/7).
- Scoped `git diff --check` for the Client Hub source tree and task register — passed.
- `graphify update .` — passed.
- No build or dev-server/browser check was performed in this pass. The user explicitly said they will inspect the local server.

## Outstanding runtime requirement

The cloud Supabase database has not been migrated. As a result, live chat features that query `hub_channels.is_private` and private-channel management cannot be called fixed in the cloud yet. Apply the checked-in migration to the intended Supabase project, then verify the channel create/list/member/revocation flows with authenticated accounts. Keep PR #145 open for review; do not merge it automatically.

## Delivery state

Branch: `redesign/client-hub-operations-workspace`

PR: #145, open

Visual approval: pending user review in the local app

Cloud migration: pending
