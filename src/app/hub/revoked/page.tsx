import React from 'react';
import type { Metadata } from 'next';
import Image from 'next/image';
import { HubStatusSignOutButton } from '@/app/hub/components/HubStatusSignOutButton';
import styles from '@/app/hub/styles/hub-status.module.scss';

export const metadata: Metadata = {
  title: 'Access Revoked | Marca Ubi Client Hub',
  robots: { index: false, follow: false },
};

export default function HubRevokedPage(): React.ReactElement {
  return (
    <main className={styles.statusViewport}>
      <section className={styles.statusCard} aria-labelledby="hub-revoked-title">
        <header className={styles.statusHeader}>
          <Image src="/images/marca-ubi-dark.svg" alt="Marca Ubi" width={120} height={22} priority />
          <span className={styles.statusBadge}>
            <span className={styles.statusDotRevoked} aria-hidden="true" />
            Access Revoked
          </span>
        </header>

        <h1 id="hub-revoked-title" className={styles.statusTitle}>
          Your Client Hub access has been revoked.
        </h1>

        <p className={styles.statusBody}>
          Your seat or project access was deactivated by an administrator. For security, any cached
          browser drafts should be cleared by signing out below.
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
