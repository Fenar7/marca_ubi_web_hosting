import React from 'react';
import type { Metadata } from 'next';
import Image from 'next/image';
import { HubStatusSignOutButton } from '@/app/hub/components/HubStatusSignOutButton';
import styles from '@/app/hub/styles/hub-status.module.scss';

export const metadata: Metadata = {
  title: 'Workspace Paused | Marca Ubi Client Hub',
  robots: { index: false, follow: false },
};

export default function HubUnavailablePage(): React.ReactElement {
  return (
    <main className={styles.statusViewport}>
      <section className={styles.statusCard} aria-labelledby="hub-unavailable-title">
        <header className={styles.statusHeader}>
          <Image src="/images/marca-ubi-dark.svg" alt="Marca Ubi" width={120} height={22} priority />
          <span className={styles.statusBadge}>
            <span className={styles.statusDotPaused} aria-hidden="true" />
            Hub Paused
          </span>
        </header>

        <h1 id="hub-unavailable-title" className={styles.statusTitle}>
          This Client Hub workspace is currently paused.
        </h1>

        <p className={styles.statusBody}>
          Your project&apos;s external Client Hub is not active at the moment, or no active projects are
          currently assigned to your account. Please reach out to your Marca Ubi account lead if you
          believe this is unexpected.
        </p>

        <div className={styles.statusActions}>
          <HubStatusSignOutButton />
          <HubStatusSignOutButton
            label="Return to sign in"
            pendingLabel="Returning to sign in..."
            redirectTo="/hub/login"
            variant="secondary"
          />
        </div>
      </section>
    </main>
  );
}
