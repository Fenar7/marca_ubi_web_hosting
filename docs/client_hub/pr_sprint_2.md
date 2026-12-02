# Client Hub Sprint 2: Client Identity Provisioning, SMTP Relay & Kill Switch

## Summary
Implements the end-to-end external Client Hub identity lifecycle, masked Custom SMTP/webhook transactional relay (`notifications@hub.marcaubi.com`), Super-Admin Kill Switch with global session revocation, role-downgrade session invalidation, and the `/hub/*` authentication shell & status surfaces.

## Deliverables
### Backend Auth, SMTP Relay & Hub Admin Actions
- `src/app/lib/hub-email-relay.ts`: Custom transactional SMTP/webhook relay sending strictly from `notifications@hub.marcaubi.com`, sanitizing CRLF headers, escaping HTML entities, and masking audit log recipients.
- `src/app/actions/client-hub-admin.ts`: Super-Admin-only Server Actions:
  - `toggleClientHubAction`: Enables Hub + bootstraps default channels, or triggers Kill Switch (`access_revoked` broadcast, orphaned client global `signOut`, SMTP notices, audit logs).
  - `provisionClientHubSeatAction`: Two-phase Auth `createUser` + DB provisioning with compensating `deleteUser` rollback, 72h temporary password TTL, `client_hub` domain isolation, and masked invite email.
  - `revokeHubMemberAction` & `issueHubPasswordResetAction`: Immediate seat revocation / forced 72h password rotation + global `signOut`.
- `src/app/actions/auth.ts`: Added `hubLoginAction` (progressive rate limiting, `client_hub` isolation, 72h TTL check, active Hub seat verification) and `hubLogoutAction`; hardened `loginAction` (blocks `client_hub`, syncs `account_domain`/`status`, routes delivery staff to `/admin/my-desk`) and `resetTemporaryPassword` (clears `client_temp_password_expires_at`, returns portal-scoped `redirectTo`).
- `src/app/actions/team.ts`: Hardened `updateTeamUserRole` with global `signOut` (`EC #6`) and full `app_metadata` sync while honoring `trg_protect_sole_admin`.
- `src/app/api/auth/callback/route.ts`: Portal-scoped PKCE callback routing (`/hub` vs `/admin/my-desk` vs `/admin`).

### External Hub Shell & Auth Surfaces (`/hub/*`)
- `src/app/hub/layout.tsx`, `HubRootClientProvider.tsx` (`purgeHubClientCaches()` clearing `localStorage`, `sessionStorage`, and IndexedDB `marca-hub-drafts`), `styles/hub-tokens.scss`, `styles/hub-status.module.scss`, `components/HubStatusSignOutButton.tsx`.
- `src/app/hub/login/{page.tsx,HubLoginForm.tsx,hub-login.module.scss}`, `src/app/hub/reset-password/page.tsx`, `src/app/hub/unavailable/page.tsx`, `src/app/hub/revoked/page.tsx`.
- `src/app/admin/reset-password/ResetPasswordForm.tsx` & `src/types/crm.ts`: Portal-aware `redirectTo` support on password rotation.

### Verification & Forensic Audit Status
- `npx tsx scripts/verify-hub-sprint-2.ts`: Passed (`62/62` Sprint 2 & Auth regression tests, `0` `tsc` errors, `0` ESLint warnings, Server Action boundary check passed).
- `npm run build`: Passed (`55/55` static pages).
- Forensic CTO PR Audit: All CRITICAL/HIGH/MEDIUM findings remediated (`0 CRITICAL / 0 HIGH / 0 MEDIUM remaining`); see [sprint_2_forensic_audit_report.md](docs/client_hub/sprint_2_forensic_audit_report.md).
