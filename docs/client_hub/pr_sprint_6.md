# Client Hub Sprint 6: Anti-Bypass DLP Pipeline, Escalation SLA Desk & Moderation Inbox

## Summary
Implements Sprint 6 of `docs/client_hub/marca_ubi_client_hub_master_prd.md` on `client-hub-sprint-6/dlp-escalations-hub-inbox` targeting `client-hub`:

1. **3-Layer Anti-Bypass DLP Pipeline (`HubComposerDlpBanner.tsx`, `src/app/actions/client-hub-messaging.ts`)**
   - Layer 1: Live `HubComposerDlpBanner` above the Hub message composer using `scanHubTextForDlp()` to warn on phone numbers, personal emails, WhatsApp/Telegram links, and obfuscated contacts.
   - Layer 2: Server-action `scanHubTextForDlp(body, whitelistValues)` checking project `hub_dlp_whitelist` before persistence, setting `dlp_flagged`, respecting `dlp_client_mode` (`hard_redact` vs `flag_and_alert`), logging `hub_dlp_incidents` & `hub_audit_logs`, and emitting `dlp_alert` Private Broadcast.
   - Layer 3: Database trigger & immutable forensic DLP evidence locks.

2. **Escalation SLA Desk (`src/app/actions/client-hub-escalations.ts`, `HubEscalationModal.tsx`, `EscalationSlaCard.tsx`, `HubWorkspaceClient.tsx`)**
   - `createHubEscalationAction` (`ESC-1001+`, `+4h` high/critical SLA, `+24h` low/medium SLA) forcing `manager_complaint` and `billing_dispute` to `super_admin_only` with zero Manager visibility or notifications.
   - `updateEscalationStatusAction` blocking Project Managers from reading or mutating `super_admin_only` tickets.

3. **Moderation & SLA Inbox (`/admin/hub-inbox`, `navigationConfig.tsx`, `WorkDetailWorkspaceClient.tsx`)**
   - Uses authenticated SSR client (`createClient()`) so PostgreSQL RLS isolates `super_admin_only` tickets into a Super-Admin-exclusive **Confidential Executive Escalations** section (`0` rows to Managers).
   - Exposes **`Redact PII`** (`redactDlpMessageAction`), **`Whitelist Brand Pattern`** (`whitelistDlpPatternAction`), **`Update SLA Status`**, and **`Intervene as PM ↗`** quick actions.

## Verification Evidence
- `npx tsx scripts/verify-hub-sprint-6.ts` (`tsc --noEmit`, `eslint --max-warnings=0`, `npm run test:boundaries`, static zero-slop/security scan, 24/24 unit/RLS/security tests) — **PASSED**
- `npm run build` (58/58 static pages + `/admin/hub-inbox`) — **PASSED**
