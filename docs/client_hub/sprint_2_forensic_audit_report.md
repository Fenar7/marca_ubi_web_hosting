# Client Hub Sprint 2 — Forensic CTO Audit Report

- **PR:** `#137` (`client-hub-sprint-2/identity-provisioning-killswitch` -> `client-hub`)
- **PRD Reference:** `docs/client_hub/marca_ubi_client_hub_master_prd.md`
- **Audit Status:** Round 1 Remediated & Verified (`0 CRITICAL / 0 HIGH / 0 MEDIUM remaining`)

---

## Forensic CTO Audit Findings (`e7028aab` + Self-Audit) & Remediations

1. **[MEDIUM] `deleteUser` Rollback Orphan Resilience (`provisionClientHubSeatAction`)** -> **REMEDIATED:** Wrapped `adminClient.auth.admin.deleteUser(targetUserId)` in a 2-attempt retry loop with immutable `team_audit_logs` orphan alert fallback if both attempts fail.
2. **[MEDIUM] Password Reset Flood Guard (`issueHubPasswordResetAction`)** -> **REMEDIATED:** Added per-admin/per-target rate limiting (`hub-reset:${caller.id}:${userId}`) via `checkRateLimit` / `recordFailedAttempt` returning `RATE_LIMITED` on threshold breach.
3. **[HIGH — Self-Audit] Stale `must_change_password` JWT Cookie Loop (`resetTemporaryPassword`)** -> **REMEDIATED:** Added `await supabase.auth.refreshSession()` immediately after `adminClient.auth.admin.updateUserById` clears `app_metadata.must_change_password: false` so Edge Proxy reads fresh JWT claims on redirect.
4. **[MEDIUM — Self-Audit] RFC 5321 Bare-LF Rejection (`hub-email-relay.ts`)** -> **REMEDIATED:** Normalized `\r?\n` to `\r\n` before dot-stuffing in `dispatchViaDirectSmtp`.
5. **[MEDIUM — Self-Audit] Archived Project & Suspended Account Seat Assignment (`provisionClientHubSeatAction`)** -> **REMEDIATED:** Blocked provisioning on `work.archived_at !== null` or `existingProfile.status === 'suspended'`, and avoided redundant `updateUserById` calls in `hubLoginAction` unless `app_metadata` is stale.

---

## Final Post-Remediation Verification Gate
- `npx tsx scripts/verify-hub-sprint-2.ts`: **PASS** (Server Action boundaries `16 files / 74 actions`, zero `any`/`@ts-ignore`/`!== 'viewer'`/`#2563eb`/AI-slop separators, `62/62` Sprint 2 + Sprint 0/CRM Auth regression tests, `0` `tsc` errors, `0` ESLint warnings).
- `npm run build`: **PASS** (`55/55` static pages including `/hub/login`, `/hub/reset-password`, `/hub/unavailable`, `/hub/revoked`).
