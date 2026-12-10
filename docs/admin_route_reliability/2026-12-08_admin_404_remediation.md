# Admin route reliability

The dashboard formerly used `notFound()` for profile query failures, missing or inactive profiles, and denied overview access. That made unrelated account and database conditions appear to be missing routes. The workspace layout also fell back to token metadata when the current profile could not be read.

The layout and dashboard now share the request-scoped authenticated profile lookup. A profile query failure or missing profile fails closed with a retry surface; inactive users are redirected to sign-in. The dashboard renders an access state for denied overview access rather than a 404. Explicit empty tab overrides deny access consistently with the proxy. Logs contain only error categories and codes.

The dev launcher reports checkout, revision, port, build directory and available physical memory. Its low-memory warning is diagnostic and does not assert the cause of a 404 or stop unrelated processes. Port conflict and cache-safety guards are preserved.

The root 404 reported in the original screenshot was not reproduced with an authenticated session. Profile-query failures are a confirmed false-404 path, but the screenshot's exact cause remains unconfirmed. The development server used webpack; the on-demand compiled-module manifest alone does not establish which routes are registered.

Focused server-boundary and launcher tests exercise profile failure, missing and suspended profiles, unauthorized access, stale metadata, signed-out redirects and low-memory diagnostics. A Chromium signed-out route test covers `/admin` and `/admin/client-hub`. Authenticated browser reloads, unknown-route behavior and isolated database/RLS integration still require their test environment.

## Delivery Gate (2026-12-08)

1. **Build and static checks — PASS.** `npm run build` completed with the isolated `.next-client-hub-route-build` output directory; `tsc --noEmit`, focused ESLint, and `npm run test:boundaries` passed.
2. **Automated behavior — PARTIAL.** 12 focused route-authentication and launcher unit tests and 21 focused navigation/overview tests passed. The full unit run completed with 1,482 passing and 17 failing; the same 17 failures were reproduced on the parent branch before these changes. The authenticated E2E and database/RLS suites were not run because the required isolated seeded environment and account are unavailable.
3. **Browser recovery (R-35 evidence) — PARTIAL.** Chromium exercised signed-out navigation to `/admin` and `/admin/client-hub`; both reached the expected login flow (1 Playwright test passed). No authenticated click-through or screenshot reproduction was possible, so this does not establish that the reported intermittent root 404 is fixed.
4. **Security and release readiness — NOT APPROVAL-READY.** Missing/error profiles fail closed and do not render CRM data; explicitly empty tab permissions deny access. Production database/RLS behavior and authenticated routes still need verification. PR remains a draft pending those checks.

The original failure's exact trigger remains unconfirmed. The implementation addresses the confirmed false-404 path where profile lookup/access conditions were converted to `notFound()` and adds diagnostics to capture the active checkout, revision, port, build directory, and memory on future local startup.
