'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  InquiryTriage,
  LogTouchpointPanel,
  QualifyPromoteForm,
  ResolveInquiry,
} from '../components/InquiryActions';
import type {
  FunnelStageOption,
  InquiryDetail,
  OwnerOption,
} from '../inquiryView';
import styles from './detail.module.scss';

export function ContactActionBar({
  email,
  phone,
}: {
  email: string | null;
  phone: string | null;
}) {
  const [copiedField, setCopiedField] = useState<'email' | 'phone' | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const digits = phone ? phone.replace(/[^\d]/g, '') : '';
  const telHref = phone ? `tel:${phone.replace(/[^+\d]/g, '')}` : null;
  const whatsappHref = digits.length >= 7 ? `https://wa.me/${digits}` : null;

  const copyValue = async (field: 'email' | 'phone', val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedField(field);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Ignore clipboard failures in restricted contexts
    }
  };

  if (!email && !phone) return null;

  return (
    <div className={styles.contactActionBar} aria-label="Quick contact actions">
      {email && (
        <>
          <a
            href={`mailto:${encodeURIComponent(email)}`}
            className={styles.actionPill}
          >
            Email
          </a>
          <button
            type="button"
            className={styles.actionPill}
            onClick={() => void copyValue('email', email)}
          >
            {copiedField === 'email' ? 'Copied email' : 'Copy email'}
          </button>
        </>
      )}
      {telHref && phone && (
        <>
          <a href={telHref} className={styles.actionPill}>
            Call
          </a>
          <button
            type="button"
            className={styles.actionPill}
            onClick={() => void copyValue('phone', phone)}
          >
            {copiedField === 'phone' ? 'Copied phone' : 'Copy phone'}
          </button>
        </>
      )}
      {whatsappHref && (
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.actionPill}
        >
          WhatsApp
        </a>
      )}
    </div>
  );
}

export function DetailManagement({
  detail,
  owners,
  stages,
  canReassign,
  canResolve,
  canUpdateInquiry,
  canViewFinancials,
}: {
  detail: InquiryDetail;
  owners: OwnerOption[];
  stages: FunnelStageOption[];
  canReassign: boolean;
  canResolve: boolean;
  canUpdateInquiry: boolean;
  canViewFinancials: boolean;
}) {
  const router = useRouter();
  const [notice, setNotice] = useState('');

  return (
    <div className={styles.managementStack}>
      {canUpdateInquiry && (
        <section className={styles.surface} aria-labelledby="triage-controls">
          <h2 id="triage-controls">Triage & Ownership</h2>
          <InquiryTriage
            key={detail.updated_at}
            detail={detail}
            owners={owners}
            canReassign={canReassign}
            onSaved={() => setNotice('Inquiry updated.')}
          />
          {notice && (
            <p className={styles.inlineNotice} role="status">
              {notice}
            </p>
          )}
        </section>
      )}

      {canUpdateInquiry && (
        <section className={styles.surface} aria-labelledby="touchpoint-heading">
          <h2 id="touchpoint-heading">Log Touchpoint</h2>
          <p className={styles.sectionHint}>
            Stamps first SLA response and syncs to the linked lead timeline.
          </p>
          <LogTouchpointPanel inquiryId={detail.id} />
        </section>
      )}

      {canResolve && !detail.has_link && !detail.test_batch && detail.state !== 'closed' && (
        <section
          className={styles.convertSurface}
          aria-labelledby="qualify-promote-heading"
        >
          <div className={styles.convertHeader}>
            <span className={styles.convertEyebrow}>Commercial Conversion</span>
            <h2 id="qualify-promote-heading">
              Qualify & Convert to Lead / Deal
            </h2>
            <p className={styles.sectionHint}>
              Promote directly into the pipeline with stage, valuation, priority,
              and next follow-up.
            </p>
          </div>
          <QualifyPromoteForm
            inquiry={detail}
            owners={owners}
            stages={stages}
            canViewFinancials={canViewFinancials}
            onSuccess={(leadId) => {
              if (leadId) {
                setNotice('Inquiry promoted to pipeline lead.');
              }
              router.refresh();
            }}
          />
        </section>
      )}

      {canResolve && (detail.has_link || (!detail.test_batch && detail.state !== 'closed')) && (
        <section className={styles.surface} aria-labelledby="lead-match-heading">
          <ResolveInquiry detail={detail} canUnlink={canResolve} />
        </section>
      )}
    </div>
  );
}
