'use client';

/**
 * @file AddMemberHeaderButton.tsx
 * @description Single primary editorial CTA in the /admin/team masthead.
 *              Dispatches 'open-add-member-modal' to trigger the global AdminWorkspaceShell
 *              provisioning modal only for active administrators, with ⌘M shortcut hint.
 * @module app/admin/(workspace)/team/components/AddMemberHeaderButton
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React, { useSyncExternalStore } from 'react';
import type { CrmUserRole } from '@/types/crm';
import styles from '../team.module.scss';

export interface AddMemberHeaderButtonProps {
  userRole: CrmUserRole;
}

const subscribeNoop = () => () => {};
const getServerShortcut = () => '⌘M';
const getClientShortcut = () =>
  typeof navigator !== 'undefined' &&
  /(Mac|iPhone|iPod|iPad)/i.test(navigator.userAgent || navigator.platform)
    ? '⌘M'
    : 'Ctrl+M';

export function AddMemberHeaderButton({
  userRole,
}: AddMemberHeaderButtonProps): React.ReactElement | null {
  const shortcutText = useSyncExternalStore(
    subscribeNoop,
    getClientShortcut,
    getServerShortcut,
  );

  if (userRole !== 'admin') {
    return null;
  }

  return (
    <button
      type="button"
      className={styles.primaryActionButton}
      onClick={() => window.dispatchEvent(new CustomEvent('open-add-member-modal'))}
      title={`Add Member (${shortcutText})`}
      aria-label="Add Member"
    >
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <line x1="12" y1="5" x2="12" y2="19" />
        <line x1="5" y1="12" x2="19" y2="12" />
      </svg>
      <span>Add Member</span>
      <kbd className={styles.memberShortcutBadge}>{shortcutText}</kbd>
    </button>
  );
}
