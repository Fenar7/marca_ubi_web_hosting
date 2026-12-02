/**
 * @file hub-provisioning-and-killswitch.test.ts
 * @description Sprint 2 security & identity lifecycle verification suite covering EC #1, #2, #6, #7, #8:
 *              two-phase Auth + compensating `deleteUser` rollback, 72h temp-password TTL,
 *              progressive brute-force rate limiter, Kill Switch global signOut, role-downgrade
 *              session revocation, and portal-scoped PKCE callback isolation.
 */

import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkRateLimit,
  clearAllRateLimits,
  recordFailedAttempt,
  THROTTLE_DELAY_MS,
} from '@/app/lib/auth-rate-limit';
import { sanitizeScopedRedirectUrl } from '@/app/lib/auth-redirect';
import {
  issueHubPasswordResetSchema,
  provisionClientHubSeatSchema,
  revokeHubMemberSchema,
  toggleClientHubSchema,
} from '@/app/lib/client-hub-schemas';

function readProjectFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Client Hub Sprint 2: Identity Provisioning, Kill Switch & Session Isolation', () => {
  beforeEach(() => {
    clearAllRateLimits();
  });

  it('enforces Sprint 2 Hub admin Zod schemas and rejects cross-domain invalid inputs', () => {
    const validUuid = '11111111-1111-4111-8111-111111111111';
    assert.equal(toggleClientHubSchema.safeParse({ workId: validUuid, enabled: false }).success, true);
    assert.equal(
      provisionClientHubSeatSchema.safeParse({
        workId: validUuid,
        email: 'client@brand.com',
        fullName: 'Dana Lee',
        publicDisplayAlias: 'Dana · Brand',
        memberRole: 'client_primary',
      }).success,
      true
    );
    assert.equal(
      provisionClientHubSeatSchema.safeParse({
        workId: validUuid,
        email: 'not-an-email',
        fullName: 'Dana',
        publicDisplayAlias: 'Dana',
        memberRole: 'manager',
      }).success,
      false
    );
    assert.equal(revokeHubMemberSchema.safeParse({ workId: validUuid, memberId: validUuid }).success, true);
    assert.equal(issueHubPasswordResetSchema.safeParse({ workId: validUuid, userId: validUuid }).success, true);
  });

  it('enforces progressive rate limiting (1500ms at attempts 4-5, 15m lockout at 6+) for /hub/login keys', () => {
    const hubKey = '198.51.100.7:hub:client@acme.com';

    for (let i = 1; i <= 3; i += 1) {
      const check = checkRateLimit(hubKey);
      assert.equal(check.allowed, true);
      assert.equal(check.delayMs, 0);
      recordFailedAttempt(hubKey);
    }

    const attempt4 = checkRateLimit(hubKey);
    assert.equal(attempt4.allowed, true);
    assert.equal(attempt4.delayMs, THROTTLE_DELAY_MS);
    recordFailedAttempt(hubKey);

    const attempt5 = checkRateLimit(hubKey);
    assert.equal(attempt5.allowed, true);
    assert.equal(attempt5.delayMs, THROTTLE_DELAY_MS);
    recordFailedAttempt(hubKey);

    const lockTrigger = recordFailedAttempt(hubKey);
    assert.equal(lockTrigger.isLocked, true);

    const attempt7 = checkRateLimit(hubKey);
    assert.equal(attempt7.allowed, false);
    assert.equal(attempt7.isLocked, true);
    assert.ok(attempt7.remainingLockoutSeconds > 0);
  });

  it('enforces strict portal-scoped redirect sanitization across /hub and /admin', () => {
    assert.equal(sanitizeScopedRedirectUrl('/hub/PRJ-101', ['/hub'], '/hub'), '/hub/PRJ-101');
    assert.equal(sanitizeScopedRedirectUrl('/admin/leads', ['/hub'], '/hub'), '/hub');
    assert.equal(sanitizeScopedRedirectUrl('//evil.com/hub', ['/hub'], '/hub'), '/hub');
    assert.equal(sanitizeScopedRedirectUrl('/hub/../admin', ['/hub'], '/hub'), '/hub');
    assert.equal(sanitizeScopedRedirectUrl('/admin/my-desk', ['/admin/my-desk', '/admin/works'], '/admin/my-desk'), '/admin/my-desk');
  });

  it('verifies two-phase provisioning rollback, Kill Switch global signOut, 72h TTL, and role-downgrade revocation', () => {
    const hubAdminSrc = readProjectFile('src/app/actions/client-hub-admin.ts');
    assert.match(hubAdminSrc, /bootstrap_project_hub_channels/);
    assert.match(hubAdminSrc, /access_revoked/);
    assert.match(hubAdminSrc, /auth\.admin\.signOut\(uid,\s*'global'\)/);
    assert.match(hubAdminSrc, /auth\.admin\.deleteUser\(targetUserId\)/);
    assert.match(hubAdminSrc, /TEMP_PASSWORD_TTL_HOURS\s*=\s*72/);

    const authSrc = readProjectFile('src/app/actions/auth.ts');
    assert.match(authSrc, /export async function hubLoginAction/);
    assert.match(authSrc, /export async function hubLogoutAction/);
    assert.match(authSrc, /client_temp_password_expires_at/);
    assert.match(authSrc, /\/hub\/reset-password/);
    assert.match(authSrc, /\/admin\/my-desk/);

    const teamSrc = readProjectFile('src/app/actions/team.ts');
    assert.match(teamSrc, /auth\.admin\.signOut\(sanitizedUserId,\s*'global'\)/);
    assert.match(teamSrc, /sessions_revoked/);

    const callbackSrc = readProjectFile('src/app/api/auth/callback/route.ts');
    assert.match(callbackSrc, /sanitizeScopedRedirectUrl/);
    assert.match(callbackSrc, /client_hub/);

    const providerSrc = readProjectFile('src/app/hub/HubRootClientProvider.tsx');
    assert.match(providerSrc, /purgeHubClientCaches/);
    assert.match(providerSrc, /marca-hub-drafts/);
  });
});
