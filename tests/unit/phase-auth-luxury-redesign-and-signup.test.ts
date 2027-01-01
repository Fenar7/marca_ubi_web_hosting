/**
 * @file phase-auth-luxury-redesign-and-signup.test.ts
 * @description Unit test suite for the shared "Front Door" auth layout and Administrative Signup Portal.
 *              Validates registration schema invariants, proxy perimeter route gating,
 *              shell typography, the single-heading rule, and anti-AI-slop guarantees.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('Auth Front Door Redesign & Administrative Signup Portal', () => {
  const read = (file: string) => fs.readFileSync(path.resolve(process.cwd(), file), 'utf8');

  const loginForm = read('src/app/admin/login/LoginForm.tsx');
  const loginPage = read('src/app/admin/login/page.tsx');
  const signupForm = read('src/app/admin/signup/SignupForm.tsx');
  const signupPage = read('src/app/admin/signup/page.tsx');
  const hubLoginPage = read('src/app/hub/login/page.tsx');
  const hubResetPage = read('src/app/hub/reset-password/page.tsx');
  const authShell = read('src/app/admin/components/auth/AdminAuthShell.tsx');
  const authShellStyles = read('src/app/admin/components/auth/AdminAuthShell.module.scss');
  const proxySource = read('src/proxy.ts');
  const authActions = read('src/app/actions/auth.ts');

  it('enforces Edge Proxy route protection for both login and signup endpoints', () => {
    assert.match(proxySource, /pathname === '\/admin\/login' \|\| pathname === '\/admin\/signup'/);
    assert.match(proxySource, /safeNext === '\/admin\/signup'/);
  });

  it('eradicates fake telemetry, residual status pills, and uppercase developer wireframe slop from Auth Shell', () => {
    assert.doesNotMatch(authShell, /ACTIVE PIPELINE/);
    assert.doesNotMatch(authShell, /₹\s*65\.4L/);
    assert.doesNotMatch(authShell, /99\.98% Uptime/);
    assert.doesNotMatch(authShell, /End-to-End Enterprise Auth Guard/);
    assert.doesNotMatch(authShell, /Commercial Intelligence · Active Telemetry/);
    assert.doesNotMatch(authShell, /v2\.4\.0/);

    // Front Door layout: one white form panel, one untinted owned photo, no video or eyebrow layer
    assert.doesNotMatch(authShell, /eyebrow|headline|CinematicLivingVideo|FluidSilkArtwork/);
    assert.doesNotMatch(authShellStyles, /quoteEyebrow|quoteHairline|showcaseVideo|videoLoaded/);
    assert.match(authShell, /bg-cover-image-2\.png/);
    assert.match(authShell, /work-image\.png/);
    assert.doesNotMatch(authShellStyles, /max-width: 1440px/);
    assert.match(authShellStyles, /grid-template-columns: minmax\(0, 45fr\) minmax\(0, 55fr\)/);
    assert.match(authShellStyles, /--auth-radius-control: 8px/);
    assert.match(authShell, /<h1 className=\{styles\.title\}>\{title\}<\/h1>/);
  });

  it('enforces direct Marca Ubi copy and a single heading across every auth page', () => {
    assert.match(loginPage, /title="Sign in to Marca Ubi"/);
    assert.match(loginPage, /description="Use your Marca Ubi account\."/);
    assert.doesNotMatch(loginPage, /Commercial Desk/);
    assert.match(signupPage, /title="Create a staff account"/);
    assert.match(hubLoginPage, /title="Sign in to your project"/);
    assert.match(hubLoginPage, /variant="hub"/);
    assert.match(hubResetPage, /title="Set a permanent password"/);
    assert.match(hubResetPage, /variant="hub"/);
    assert.doesNotMatch(loginForm, /<h1|<h2/);
    assert.doesNotMatch(signupForm, /<h1|<h2/);
  });

  it('guarantees zero generic serif typography (Playfair Display) across all auth desks', () => {
    const loginStyles = read('src/app/admin/login/login.module.scss');
    const signupStyles = read('src/app/admin/signup/signup.module.scss');

    assert.doesNotMatch(loginStyles, /Playfair Display|Didot|Bodoni|Georgia/);
    assert.doesNotMatch(signupStyles, /Playfair Display|Didot|Bodoni|Georgia/);
    assert.doesNotMatch(authShellStyles, /Playfair Display|Didot|Bodoni|Georgia/);
    assert.match(loginStyles, /var\(--font-graphik\)|--auth-font-text|--font-graphik/);
    assert.match(signupStyles, /var\(--font-graphik\)|--auth-font-text|--font-graphik/);
  });

  it('implements labelled controls, inline errors and eradicates unconfigured social auth in LoginForm', () => {
    assert.doesNotMatch(loginForm, /Sign In with Google/);
    assert.doesNotMatch(loginForm, /styles\.googleBtn/);
    assert.doesNotMatch(loginForm, /styles\.badgeWrapper/);
    assert.doesNotMatch(loginForm, /styles\.brandLogo/);

    assert.match(loginForm, /name="email"/);
    assert.match(loginForm, /name="password"/);
    assert.match(loginForm, /aria-invalid=/);
    assert.match(loginForm, /noValidate/);
    assert.match(loginForm, /href="\/admin\/signup"/);
  });

  it('implements registration controls, honeypot, and terms agreement while eradicating social auth in SignupForm', () => {
    assert.doesNotMatch(signupForm, /Sign Up with Google/);
    assert.doesNotMatch(signupForm, /styles\.googleBtn/);
    assert.doesNotMatch(signupForm, /styles\.badgeWrapper/);
    assert.doesNotMatch(signupForm, /styles\.brandLogo/);

    assert.match(signupForm, /name="website"/);
    assert.match(signupForm, /name="fullName"/);
    assert.match(signupForm, /name="email"/);
    assert.match(signupForm, /name="password"/);
    assert.match(signupForm, /name="terms"/);
    assert.match(signupForm, /href="\/admin\/login"/);
  });

  it('implements robust signupAction with rate limiting, profile provisioning, and rollback defense', () => {
    assert.match(authActions, /export async function signupAction/);
    assert.match(authActions, /const SignupSchema = z\.object/);
    assert.match(authActions, /checkRateLimit\(rateLimitKey\)/);
    assert.match(authActions, /adminClient\.from\('profiles'\)\.insert/);
    assert.match(authActions, /adminClient\.auth\.admin\.deleteUser\(data\.user\.id\)/);
  });
});
