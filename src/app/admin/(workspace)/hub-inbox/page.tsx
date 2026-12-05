/**
 * @file page.tsx
 * @description Redirects legacy `/admin/hub-inbox` route to the unified `/admin/client-hub`
 *              Control Center (`SLA Escalations` tab).
 * @module app/admin/(workspace)/hub-inbox/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

export default function HubInboxRedirectPage(): never {
  redirect('/admin/client-hub?tab=escalations');
}
