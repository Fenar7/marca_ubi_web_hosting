/**
 * @file AdminAuthShell.tsx
 * @description Shared authentication shell for every Marca Ubi auth surface (staff and Client Hub).
 *              Implements the approved "Front Door" layout: a white form panel carrying the wordmark,
 *              the single page `h1`, the optional subline and the form slot, paired with an untinted
 *              owned photograph. On mobile the photograph becomes a top strip above the panel.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import styles from './AdminAuthShell.module.scss';

export interface AdminAuthShellProps {
  /** Single `h1` of the page; forms must not render a second heading. */
  title: string;
  /** One subline under the `h1`. */
  description?: string;
  /** Selects the photograph and the panel/footer treatment. */
  variant?: 'staff' | 'hub';
  children: React.ReactNode;
}

const BRAND_PHOTOS: Record<'staff' | 'hub', string> = {
  staff: '/images/bg-cover-image-2.png',
  hub: '/images/work-image.png',
};

export function AdminAuthShell({
  title,
  description,
  variant = 'staff',
  children,
}: AdminAuthShellProps): React.ReactElement {
  const photo = BRAND_PHOTOS[variant];

  return (
    <main className={styles.canvas} data-auth-variant={variant}>
      <div className={styles.frame}>
        <section className={styles.formPanel}>
          <header className={styles.panelHeader}>
            <Link href="/" className={styles.wordmark} aria-label="Marca Ubi — home">
              <Image
                src="/images/marca-ubi-dark.svg"
                alt="Marca Ubi."
                width={132}
                height={28}
                priority
                className={styles.wordmarkLogo}
              />
            </Link>
          </header>
          <div className={styles.formColumn}>
            <div className={styles.intro}>
              <h1 className={styles.title}>{title}</h1>
              {description ? <p className={styles.description}>{description}</p> : null}
            </div>
            <div className={styles.formSlot}>{children}</div>
          </div>
        </section>
        <aside className={styles.brandPanel} aria-hidden="true">
          <Image
            src={photo}
            alt=""
            fill
            priority
            sizes="(max-width: 1023px) 100vw, 55vw"
            className={styles.brandPhoto}
          />
        </aside>
      </div>
    </main>
  );
}
