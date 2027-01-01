# Login & Auth Surface Redesign — Subplan (branch `redesign/client-hub-operations-workspace`, PR #145)

Approved plan: strip the perfume-ad "living brand systems" layer from the shared auth
surface and replace it with the "front door" layout. One design system for staff login,
staff signup, staff password reset, Client Hub login and Client Hub password reset.

## Design contract (all auth pages)

| Role | Value |
| --- | --- |
| Canvas background | `#f5f5f3` |
| Form panel | `#ffffff`, hairline `1px solid #e3e3df` |
| Ink | `#111111`; secondary `#454542`; muted `#696965` |
| Accent (primary button) | `#ea002a`; hover `#c40023`; active `#a8001d`; text `#ffffff` |
| Error | text `#9c001e`, background `#fff0f2`, border `#f5b7c0` |
| Focus ring | `2px solid #9c001e`, offset 2px (inputs: 3px rose halo) |
| Type | Circular XX for the single `h1` + wordmark; Graphik for labels, inputs, helper copy |
| Display heading | 36px / 40px desktop, 28px / 34px phone |
| Controls | 48px tall, 8px radius, 16px input text |

- Layout: full-bleed 45/55 split across the whole viewport (no max-width frame, so no canvas
  strips on wide monitors). Desktop (>= 1024px): 45% white form panel / 55% untinted photo.
  The 400px form column and the top wordmark share the same left edge, centred horizontally in
  the panel with equal gutters; the form column is vertically centred. Wordmark links to `/`.
- Mobile (< 1024px): single column, 160px photo strip on top (140px under 640px), white panel
  below, 24px side padding, 48px controls.
- Photo (owned assets in `public/images/`, no tint, `object-fit: cover`):
  `staff` variant -> `/images/bg-cover-image-2.png`; `hub` variant -> `/images/work-image.png`.
- One `h1` per page, rendered by the shell from `title`. Forms carry no second heading.
  No eyebrows, no decorative lines, no video, no copyright line.

### Shell API

```ts
AdminAuthShell({ title, description?, variant?: 'staff' | 'hub', children })
```

### Copy (approved)

| Page | `title` (h1) | `description` |
| --- | --- | --- |
| Staff login | Sign in to Marca Ubi | Use your Marca Ubi account. |
| Staff signup | Create a staff account | Use your work email to register. |
| Staff reset | Set a new password | Choose a permanent password before opening your workspace. |
| Hub login | Sign in to your project | Track milestones, review deliverables and stay aligned with your Marca Ubi team. |
| Hub reset | Set a permanent password | Your 72-hour temporary password must be replaced before entering your project workspace. |

Help line on staff login, below the form:
`Locked out or forgotten your password? Email agency security` linking `mailto:security@marcaubi.com`.

## Form contract

- Labels always visible above inputs; placeholders removed (except format hints where useful).
- No leading icons inside inputs. Password visibility toggle stays, hit area 48x48.
- Inline field-level errors: icon + text below the field, `aria-invalid`, `aria-describedby`.
  Client-side checks only (required, email shape, password length/match) — server action
  contracts are not changed. Server/global failures keep the existing alert box.
- Primary button 48px, `#ea002a`, loading spinner + label, `aria-busy`, disabled state.
- All states kept: hover, focus-visible, disabled, loading, empty, error, success.

## Work split

- Agent A (shell): `AdminAuthShell.tsx`, `AdminAuthShell.module.scss`, page props for
  admin login / signup / reset-password and hub login.
- Agent B (forms): `LoginForm.tsx` + scss, `SignupForm.tsx` + scss, `ResetPasswordForm.tsx` +
  scss, `HubLoginForm.tsx` + scss.
- Lead: `hub/reset-password/page.tsx`, legacy auth unit tests, checks, browser review,
  graphify, context register, commit + push.

## Verification

- `npx tsc --noEmit`, auth unit tests, `npm run test:boundaries`, production build.
- Browser pass on port 3004 at 360 / 768 / 1280: no overflow, contrast, keyboard order,
  inline validation, loading state, reduced-motion.
- Baseline (before any change): `phase-auth-luxury-redesign-and-signup` passes 7/7;
  `phase-1-brand-upgrade-auth-and-typography` and `phase-2-redesign-auth-portal` already
  fail in this runner because they import extensionless TS modules. Their static
  assertions are updated to the approved copy; the runner issue is left untouched.

## Execution record (2027-01-01)

- Shell + 5 page files: `AdminAuthShell.tsx`, `AdminAuthShell.module.scss`, `admin/login|signup|reset-password/page.tsx`, `hub/login/reset-password page.tsx`.
- Forms: `LoginForm`, `SignupForm`, `ResetPasswordForm`, `HubLoginForm` + their four SCSS modules; `noValidate` forms with client-side field validation, server `validationErrors` mapped on signup.
- Images chosen: staff `bg-cover-image-2.png`, hub `work-image.png`; help mailto `security@marcaubi.com`.
- Legacy auth tests rewritten to the approved copy/layout (17/17 pass with `npx tsx --test`).
- Checks: `npx tsc --noEmit` 0 errors; `npm run test:boundaries` 100%; `npm run build` compiled; browser 1280/768/390: no overflow, no console errors, inline errors announce, lowContrast 0.
- Open: `CinematicLivingVideo.tsx` deletion was blocked by approval, file is unused.
