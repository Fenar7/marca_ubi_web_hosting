'use client';

/**
 * @file HubWelcomeBanner.tsx
 * @description Dismissible Client Hub onboarding banner displaying the caller's seat role
 *              badge and core portal capabilities. Defers `localStorage` read to `useEffect`
 *              so SSR and initial client hydration match with zero hydration mismatch.
 * @module hub/components/HubWelcomeBanner
 */

import React, { useSyncExternalStore } from 'react';
import styles from './HubWelcomeBanner.module.scss';

export type HubSeatRole = 'client_primary' | 'client_stakeholder' | 'agency_staff';

export interface HubWelcomeBannerProps {
  seatRole: HubSeatRole;
  compact?: boolean;
}

const STORAGE_KEY = 'marca_ubi_hub_welcome_dismissed_v1';

const SEAT_BADGE_MAP: Readonly<Record<HubSeatRole, { label: string; className: string }>> = {
  client_primary: {
    label: 'Client Primary · Sign-Off Authority',
    className: styles.seatBadge,
  },
  client_stakeholder: {
    label: 'Client Stakeholder · Collaborator',
    className: `${styles.seatBadge} ${styles.seatBadgeStakeholder}`,
  },
  agency_staff: {
    label: 'Agency Staff Preview',
    className: `${styles.seatBadge} ${styles.seatBadgeAgency}`,
  },
};

const CAPABILITY_TILES: ReadonlyArray<{ title: string; description: string }> = [
  {
    title: 'Chat',
    description: 'Collaborate in project channels, share Google Drive links, and reply in threads.',
  },
  {
    title: 'Voice Notes',
    description: 'Record up to 2-minute audio updates directly inside channels and threads.',
  },
  {
    title: 'Milestones & Sign-Off',
    description: 'Track delivery progress, preview Drive deliverables, and record approvals.',
  },
  {
    title: 'Escalations',
    description: 'Submit SLA-tracked escalation requests when executive intervention is needed.',
  },
];

const WELCOME_EVENT = 'marca-hub-welcome-change';

function subscribeWelcomeBanner(callback: () => void): () => void {
  window.addEventListener('storage', callback);
  window.addEventListener(WELCOME_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(WELCOME_EVENT, callback);
  };
}

function getWelcomeBannerSnapshot(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'true';
  } catch {
    return true;
  }
}

function getWelcomeBannerServerSnapshot(): boolean {
  return false;
}

export function HubWelcomeBanner({
  seatRole,
  compact = false,
}: HubWelcomeBannerProps): React.ReactElement | null {
  const visible = useSyncExternalStore(
    subscribeWelcomeBanner,
    getWelcomeBannerSnapshot,
    getWelcomeBannerServerSnapshot
  );

  if (!visible) {
    return null;
  }

  function handleDismiss(): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, 'true');
    } catch {
      // Storage unavailable in restricted browsing contexts
    }
    window.dispatchEvent(new Event(WELCOME_EVENT));
  }

  const badge = SEAT_BADGE_MAP[seatRole];

  return (
    <section
      className={`${styles.banner} ${compact ? styles.bannerCompact : ''}`}
      aria-label="Client Hub orientation"
    >
      <div className={styles.headerRow}>
        <div className={styles.titleBlock}>
          <span className={badge.className}>{badge.label}</span>
          <h2 className={styles.heading}>Welcome to your Marca Ubi Client Hub</h2>
        </div>
        <button
          type="button"
          className={styles.dismissBtn}
          onClick={handleDismiss}
          aria-label="Dismiss welcome banner"
        >
          Dismiss
        </button>
      </div>

      <div className={styles.tileGrid}>
        {CAPABILITY_TILES.map((tile) => (
          <div key={tile.title} className={styles.tile}>
            <span className={styles.tileTitle}>{tile.title}</span>
            <span className={styles.tileDesc}>{tile.description}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
