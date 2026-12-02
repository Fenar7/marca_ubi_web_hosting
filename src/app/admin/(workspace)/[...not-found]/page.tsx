/**
 * @file page.tsx
 * @description Catch-all boundary inside `/admin/(workspace)` so unmatched CRM sub-paths
 *              invoke the scoped `WorkspaceNotFound` boundary inside `AdminWorkspaceShell`
 *              instead of falling through to the public root `/_not-found` screen.
 * @module app/admin/(workspace)/[...not-found]/page
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { notFound } from 'next/navigation';

export default function AdminWorkspaceCatchAllNotFound(): never {
  notFound();
}
