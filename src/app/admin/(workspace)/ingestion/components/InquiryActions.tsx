'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  addInquiryAction,
  findInquiryMatchesAction,
  linkInquiryAction,
  logInquiryTouchpointAction,
  promoteInquiryAction,
  unlinkInquiryLeadAction,
  updateInquiryAction,
} from '@/app/actions/inquiries';
import { SERVICE_CATEGORIES } from '@/app/lib/lead-schemas';
import {
  INQUIRY_PREFERRED_CHANNELS,
  INQUIRY_PRIORITIES,
} from '@/app/lib/inquiry-schemas';
import {
  CHANNEL_LABELS,
  STATE_LABELS,
  TOUCHPOINT_CHANNEL_LABELS,
  type FunnelStageOption,
  type InquiryDetail,
  type InquiryRow,
  type InquiryState,
  type InquiryTouchpointChannel,
  type LeadMatch,
  type OwnerOption,
} from '../inquiryView';
import { CountryPhoneInput } from '@/app/components/ui/CountryPhoneInput';
import styles from './IngestionWorkspaceClient.module.scss';

type LinkMode = 'review' | 'link' | 'create';
type Lookup = {
  busy: boolean;
  matches: LeadMatch[] | null;
  error: string;
  leadId: string;
};

const initialLookup: Lookup = {
  busy: false,
  matches: null,
  error: '',
  leadId: '',
};

/** Match choices are tied to the current contact input. Changing identity invalidates old choices. */
function useLeadMatches() {
  const [lookup, setLookup] = useState<Lookup>(initialLookup);
  const generation = useRef(0);

  function reset() {
    generation.current += 1;
    setLookup(initialLookup);
  }

  async function find(email: string, phone: string) {
    if (!email.trim() && !phone.trim()) return;
    const request = ++generation.current;
    setLookup({ ...initialLookup, busy: true });
    try {
      const result = await findInquiryMatchesAction({ email, phone });
      if (request !== generation.current) return;
      setLookup(
        result.success
          ? {
              ...initialLookup,
              matches: result.data,
              leadId: result.data.length === 1 ? result.data[0].id : '',
            }
          : { ...initialLookup, error: result.error },
      );
    } catch (error) {
      console.error(
        '[inquiries] Lead lookup could not complete',
        error instanceof Error ? error.name : 'Unknown',
      );
      if (request === generation.current) {
        setLookup({
          ...initialLookup,
          error: 'Could not load matches. Try again.',
        });
      }
    }
  }

  function select(leadId: string) {
    setLookup((previous) => ({ ...previous, leadId }));
  }

  return { lookup, find, select, reset };
}

interface MatchPickerProps {
  email: string;
  phone: string;
  disabled?: boolean;
  autoLoad?: boolean;
  lookup: ReturnType<typeof useLeadMatches>;
}

/** Keeps lead linking explicit while optionally auto-loading matching leads on detail mount. */
function MatchPicker({
  email,
  phone,
  disabled,
  autoLoad = false,
  lookup: selection,
}: MatchPickerProps) {
  const groupId = useId();
  const { lookup, find, select } = selection;
  const hasAutoLoaded = useRef(false);

  useEffect(() => {
    if (!autoLoad || hasAutoLoaded.current) return;
    if (!email.trim() && !phone.trim()) return;
    hasAutoLoaded.current = true;
    void find(email, phone);
  }, [autoLoad, email, phone, find]);

  return (
    <section className={styles.matchSection} aria-label="Matching leads">
      <div className={styles.matchHeaderRow}>
        <button
          type="button"
          className={styles.secondary}
          disabled={disabled || lookup.busy || (!email.trim() && !phone.trim())}
          onClick={() => void find(email, phone)}
        >
          {lookup.busy
            ? 'Checking for matches...'
            : lookup.matches !== null
              ? 'Refresh matches'
              : 'Check for matching leads'}
        </button>
      </div>
      {lookup.error && (
        <p className={styles.error} role="alert">
          {lookup.error}
        </p>
      )}
      {lookup.matches?.length === 0 && (
        <p className={styles.mutedText} role="status">
          No matching CRM leads found for this email, domain, or phone.
        </p>
      )}
      {lookup.matches && lookup.matches.length > 0 && (
        <fieldset className={styles.matches}>
          <legend>Matching CRM leads ({lookup.matches.length})</legend>
          {lookup.matches.map((lead) => (
            <label key={lead.id} className={styles.matchOption}>
              <input
                type="radio"
                name={groupId}
                value={lead.id}
                checked={lookup.leadId === lead.id}
                disabled={disabled}
                onChange={() => select(lead.id)}
              />
              <span>
                <strong>{lead.name}</strong>
                <small>
                  {lead.lead_ref}
                  {lead.company ? ' | ' + lead.company : ''}
                </small>
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </section>
  );
}

interface AddInquiryProps {
  owners: OwnerOption[];
  canResolve: boolean;
  canViewFinancials: boolean;
  onSaved: (id: string) => void;
}

/** Auto-opens the Add Inquiry dialog when launched via /admin/ingestion?action=add and clears the query flag. */
function AddInquiryUrlSync({
  onOpenRequested,
}: {
  onOpenRequested: () => void;
}) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const handledRef = useRef(false);

  useEffect(() => {
    if (searchParams.get('action') !== 'add') {
      handledRef.current = false;
      return;
    }
    if (handledRef.current) return;
    handledRef.current = true;

    const frame = requestAnimationFrame(() => {
      onOpenRequested();
    });

    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete('action');
    const query = nextParams.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });

    return () => cancelAnimationFrame(frame);
  }, [searchParams, pathname, router, onOpenRequested]);

  return null;
}

/** Native dialog provides modal focus containment and returns focus to the invoking button when closed. */
export function AddInquiry({
  owners,
  canResolve,
  canViewFinancials,
  onSaved,
}: AddInquiryProps) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);

  const openDialog = useCallback(() => {
    setOpen(true);
    if (dialog.current && !dialog.current.open) {
      dialog.current.showModal();
    }
    requestAnimationFrame(() =>
      dialog.current?.querySelector('input')?.focus(),
    );
  }, []);

  return (
    <>
      <Suspense fallback={null}>
        <AddInquiryUrlSync onOpenRequested={openDialog} />
      </Suspense>
      <button
        type="button"
        className={styles.primaryHeaderBtn}
        onClick={openDialog}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
        <span>Add inquiry</span>
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={id}
        className={styles.dialog}
        onClose={() => {
          setOpen(false);
          setPending(false);
        }}
        onCancel={(event) => {
          if (pending) event.preventDefault();
        }}
      >
        <header className={styles.dialogHeader}>
          <div>
            <h2 id={id}>Add inquiry</h2>
            <p className={styles.dialogSubtitle}>
              Record a phone, email, referral, or walk-in brief.
            </p>
          </div>
          <button
            type="button"
            className={styles.close}
            disabled={pending}
            onClick={() => dialog.current?.close()}
            aria-label="Close form"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </header>
        {open && (
          <div className={styles.dialogBody}>
            <AddInquiryForm
              owners={owners}
              canResolve={canResolve}
              canViewFinancials={canViewFinancials}
              onSaved={onSaved}
              onClose={() => dialog.current?.close()}
              onPending={setPending}
            />
          </div>
        )}
      </dialog>
    </>
  );
}

/** An idempotency key belongs to the draft intent and stays unchanged when staff retry a failed save. */
function AddInquiryForm({
  owners,
  canResolve,
  canViewFinancials,
  onSaved,
  onClose,
  onPending,
}: AddInquiryProps & {
  onClose: () => void;
  onPending: (pending: boolean) => void;
}) {
  const selection = useLeadMatches();
  const idempotencyKey = useRef<string | null>(null);
  const inFlight = useRef(false);
  const [linkMode, setLinkMode] = useState<LinkMode>('review');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    if (!email.trim() && !phone.trim()) {
      setError('Enter an email or phone number.');
      return;
    }
    if (linkMode === 'link' && !selection.lookup.leadId) {
      setError('Select a matching lead before saving.');
      return;
    }
    const form = new FormData(event.currentTarget);
    const value = (key: string) => String(form.get(key) ?? '').trim();
    const received = value('receivedAt');
    const receivedAt = received ? new Date(received) : null;
    if (receivedAt && !Number.isFinite(receivedAt.valueOf())) {
      setError('Enter a valid received date and time.');
      return;
    }

    const rawExpectedVal = value('expectedValue');
    inFlight.current = true;
    onPending(true);
    setPending(true);
    setError('');
    try {
      idempotencyKey.current ??= crypto.randomUUID();
      const result = await addInquiryAction({
        idempotencyKey: idempotencyKey.current,
        name: value('name'),
        email: email.trim(),
        phone: phone.trim(),
        company: value('company'),
        serviceCategory: value('serviceCategory') || null,
        preferredChannel: value('preferredChannel') || null,
        priority: value('priority') || null,
        expectedValue:
          canViewFinancials && rawExpectedVal ? Number(rawExpectedVal) : null,
        summary: value('summary'),
        originalChannel: value('originalChannel'),
        receivedAt: receivedAt?.toISOString(),
        ownerId: value('ownerId') || null,
        linkMode,
        leadId: linkMode === 'link' ? selection.lookup.leadId : undefined,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      onClose();
      onSaved(result.data.id);
    } catch (err) {
      console.error(
        '[inquiries] Add request could not complete',
        err instanceof Error ? err.name : 'Unknown',
      );
      setError(
        'Could not confirm the save. Retry this draft to check its result.',
      );
    } finally {
      inFlight.current = false;
      onPending(false);
      setPending(false);
    }
  }

  return (
    <form
      className={styles.entryForm}
      onSubmit={(event) => void save(event)}
      aria-busy={pending}
    >
      <fieldset disabled={pending}>
        <div className={styles.formGrid}>
          <label>
            Contact name
            <input name="name" autoComplete="name" required maxLength={100} />
          </label>
          <label>
            Company
            <input name="company" autoComplete="organization" maxLength={120} />
          </label>
          <label>
            Email
            <input
              type="email"
              name="email"
              autoComplete="email"
              maxLength={255}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                selection.reset();
              }}
            />
          </label>
          <div className={styles.fieldGroup}>
            <label htmlFor="add-inquiry-phone">Phone</label>
            <CountryPhoneInput
              id="add-inquiry-phone"
              name="phone"
              value={phone}
              onChange={(nextPhone) => {
                setPhone(nextPhone);
                selection.reset();
              }}
              defaultCountry="AE"
              variant="admin"
              disabled={pending}
            />
          </div>
          <label>
            Received via
            <select name="originalChannel" required defaultValue="">
              <option value="" disabled>
                Select a channel
              </option>
              {Object.entries(CHANNEL_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Preferred contact channel
            <select name="preferredChannel" defaultValue="Any">
              {INQUIRY_PREFERRED_CHANNELS.map((channel) => (
                <option key={channel} value={channel}>
                  {channel}
                </option>
              ))}
            </select>
          </label>
          <label>
            Service category
            <select name="serviceCategory" defaultValue="">
              <option value="">Not specified</option>
              {SERVICE_CATEGORIES.map((service) => (
                <option key={service} value={service}>
                  {service}
                </option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select name="priority" defaultValue="Medium">
              {INQUIRY_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {priority}
                </option>
              ))}
            </select>
          </label>
          {canViewFinancials && (
            <label>
              Estimated value (INR)
              <input
                type="number"
                name="expectedValue"
                min="0"
                step="1000"
                placeholder="0"
              />
            </label>
          )}
          <label>
            Owner
            <select name="ownerId" defaultValue="">
              <option value="">Unassigned</option>
              {owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.name}
                </option>
              ))}
            </select>
          </label>
          <label className={canViewFinancials ? undefined : styles.wide}>
            Received at <small>Local time, defaults to now</small>
            <input type="datetime-local" name="receivedAt" />
          </label>
          <label className={styles.wide}>
            Inquiry summary
            <textarea name="summary" rows={4} required maxLength={4000} />
          </label>
          {canResolve && (
            <label className={styles.wide}>
              Lead handling
              <select
                value={linkMode}
                onChange={(event) =>
                  setLinkMode(event.target.value as LinkMode)
                }
              >
                <option value="review">Save for review</option>
                <option value="link">Link to an existing lead</option>
                <option value="create">Create a lead immediately</option>
              </select>
            </label>
          )}
        </div>
        {linkMode !== 'review' && (
          <MatchPicker
            email={email}
            phone={phone}
            disabled={pending}
            lookup={selection}
          />
        )}
      </fieldset>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      <footer className={styles.dialogFooter}>
        <button
          type="button"
          className={styles.secondary}
          onClick={onClose}
          disabled={pending}
        >
          Cancel
        </button>
        <button
          type="submit"
          className={styles.primaryHeaderBtn}
          disabled={
            pending || (linkMode === 'link' && !selection.lookup.leadId)
          }
        >
          {pending ? 'Saving...' : 'Save inquiry'}
        </button>
      </footer>
    </form>
  );
}

interface TriageProps {
  detail: InquiryDetail;
  owners: OwnerOption[];
  canReassign?: boolean;
  onSaved: () => void;
}

export function InquiryTriage({
  detail,
  owners,
  canReassign = true,
  onSaved,
}: TriageProps) {
  const [state, setState] = useState<InquiryState>(detail.state);
  const router = useRouter();
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const data = new FormData(event.currentTarget);
    lock.current = true;
    setPending(true);
    setError('');
    try {
      const nextOwner = canReassign
        ? String(data.get('ownerId') ?? '') || null
        : detail.assigned_to;
      const response = await updateInquiryAction({
        inquiryId: detail.id,
        expectedUpdatedAt: detail.updated_at,
        ownerId: nextOwner,
        state,
        closeReason:
          state === 'closed'
            ? String(data.get('closeReason') ?? '').trim()
            : null,
      });
      if (response.success) {
        onSaved();
        router.refresh();
      } else {
        setError(response.error);
      }
    } catch (err) {
      console.error(
        '[inquiries] Triage request could not complete',
        err instanceof Error ? err.name : 'Unknown',
      );
      setError('Could not confirm the update. Refresh and try again.');
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  const hasOwnerOption = owners.some(
    (owner) => owner.id === detail.assigned_to,
  );

  return (
    <form
      onSubmit={(event) => void save(event)}
      className={styles.triageForm}
      aria-busy={pending}
    >
      <fieldset disabled={pending}>
        <legend>Triage decision</legend>
        {canReassign && (
          <label>
            Owner
            <select name="ownerId" defaultValue={detail.assigned_to ?? ''}>
              <option value="">Unassigned</option>
              {detail.assigned_to && !hasOwnerOption && (
                <option value={detail.assigned_to}>Current owner</option>
              )}
              {owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Status
          <select
            value={state}
            onChange={(event) => setState(event.target.value as InquiryState)}
          >
            {Object.entries(STATE_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {state === 'closed' && (
          <label>
            Reason for closing
            <input
              name="closeReason"
              required
              maxLength={500}
              defaultValue={detail.close_reason ?? ''}
              placeholder="e.g. Spam submission, duplicate, out of scope"
            />
          </label>
        )}
      </fieldset>
      {error && (
        <div className={styles.errorBlock} role="alert">
          <p className={styles.error}>{error}</p>
          <button
            type="button"
            className={styles.secondary}
            onClick={() => router.refresh()}
          >
            Reload inquiry
          </button>
        </div>
      )}
      <button type="submit" className={styles.secondary} disabled={pending}>
        {pending ? 'Saving...' : 'Save triage'}
      </button>
    </form>
  );
}

/**
 * Auto-loads matching CRM leads on mount so operators immediately spot duplicates
 * before promoting, and supports linking or unlinking existing leads.
 */
export function ResolveInquiry({
  detail,
  canUnlink = true,
}: {
  detail: InquiryDetail;
  canUnlink?: boolean;
}) {
  const selection = useLeadMatches();
  const router = useRouter();
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [error, setError] = useState('');

  async function resolve(linkMode: 'link' | 'create') {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError('');
    try {
      const result = await linkInquiryAction({
        inquiryId: detail.id,
        expectedUpdatedAt: detail.updated_at,
        linkMode,
        leadId: linkMode === 'link' ? selection.lookup.leadId : undefined,
      });
      if (result.success) router.refresh();
      else setError(result.error);
    } catch (err) {
      console.error(
        '[inquiries] Link request could not complete',
        err instanceof Error ? err.name : 'Unknown',
      );
      setError('Could not confirm the link. Refresh and try again.');
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  async function handleUnlink() {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setError('');
    try {
      const result = await unlinkInquiryLeadAction({
        inquiryId: detail.id,
        expectedUpdatedAt: detail.updated_at,
      });
      if (result.success) {
        setConfirmUnlink(false);
        router.refresh();
      } else {
        setError(result.error);
      }
    } catch (err) {
      console.error(
        '[inquiries] Unlink request could not complete',
        err instanceof Error ? err.name : 'Unknown',
      );
      setError('Could not unlink lead. Refresh and try again.');
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  if (detail.has_link) {
    return (
      <section
        className={styles.resolve}
        aria-label="Linked lead management"
        aria-busy={pending}
      >
        <h3 id="lead-match-heading">Linked CRM lead</h3>
        {detail.lead_id ? (
          <Link href={`/admin/leads/${detail.lead_id}`} className={styles.leadLinkBtn}>
            <span>Open {detail.linked_lead_ref ?? 'Lead Record'}</span>
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              <polyline points="15 3 21 3 21 9" />
              <line x1="10" y1="14" x2="21" y2="3" />
            </svg>
          </Link>
        ) : (
          <p className={styles.mutedText}>
            Linked lead record is outside your current lead visibility scope.
          </p>
        )}
        {canUnlink && (
          <div className={styles.inlineActions}>
            {!confirmUnlink ? (
              <button
                type="button"
                className={styles.secondary}
                disabled={pending}
                onClick={() => setConfirmUnlink(true)}
              >
                Unlink lead
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className={styles.dangerButton}
                  disabled={pending}
                  onClick={() => void handleUnlink()}
                >
                  {pending ? 'Unlinking...' : 'Confirm unlink'}
                </button>
                <button
                  type="button"
                  className={styles.secondary}
                  disabled={pending}
                  onClick={() => setConfirmUnlink(false)}
                >
                  Cancel
                </button>
              </>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      className={styles.resolve}
      aria-label="Match or link existing lead"
      aria-busy={pending}
    >
      <h3 id="lead-match-heading">Existing lead match</h3>
      <MatchPicker
        email={detail.email ?? ''}
        phone={detail.phone ?? ''}
        disabled={pending}
        autoLoad
        lookup={selection}
      />
      <div className={styles.inlineActions}>
        {selection.lookup.leadId && (
          <button
            type="button"
            className={styles.primaryHeaderBtn}
            disabled={pending}
            onClick={() => void resolve('link')}
          >
            {pending ? 'Linking...' : 'Link selected lead'}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </section>
  );
}

interface QualifyPromoteFormProps {
  inquiry: Pick<
    InquiryRow,
    | 'id'
    | 'inquiry_ref'
    | 'name'
    | 'company'
    | 'email'
    | 'phone'
    | 'summary'
    | 'assigned_to'
    | 'expected_value'
    | 'priority'
    | 'updated_at'
  > & {
    company_website?: string | null;
    industry?: string | null;
    budget?: string | null;
  };
  owners: OwnerOption[];
  stages: FunnelStageOption[];
  canViewFinancials: boolean;
  onSuccess?: (leadId: string | null) => void;
  onCancel?: () => void;
  onPending?: (pending: boolean) => void;
}

/**
 * Dedicated qualification & conversion workflow calling `promote_inquiry_to_lead`.
 * Uses Marca Ubi `#ea002a` exclusively for conversion commitment.
 */
export function QualifyPromoteForm({
  inquiry,
  owners,
  stages,
  canViewFinancials,
  onSuccess,
  onCancel,
  onPending,
}: QualifyPromoteFormProps) {
  const router = useRouter();
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const availableStages =
    stages.length > 0
      ? stages
      : [
          { id: 'new', name: 'New', bucket: 'open' },
          { id: 'qualified', name: 'Qualified', bucket: 'open' },
          { id: 'proposal', name: 'Proposal Sent', bucket: 'potential' },
          { id: 'negotiation', name: 'Negotiation', bucket: 'potential' },
        ];

  const hasOwnerOption = owners.some(
    (owner) => owner.id === inquiry.assigned_to,
  );

  async function handlePromote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const form = new FormData(event.currentTarget);
    const val = (key: string) => String(form.get(key) ?? '').trim();

    const followUpRaw = val('nextFollowUp');
    const followUpDate = followUpRaw ? new Date(followUpRaw) : null;
    if (followUpDate && !Number.isFinite(followUpDate.valueOf())) {
      setError('Enter a valid follow-up date and time.');
      return;
    }

    const expectedValNum =
      canViewFinancials && val('expectedValue')
        ? Number(val('expectedValue'))
        : 0;

    lock.current = true;
    setPending(true);
    onPending?.(true);
    setError('');
    try {
      const result = await promoteInquiryAction({
        inquiryId: inquiry.id,
        expectedUpdatedAt: inquiry.updated_at,
        stageName: val('stageName') || 'New',
        expectedValue: expectedValNum,
        priority: val('priority') || 'Medium',
        assignedTo: val('assignedTo') || null,
        nextFollowUp: followUpDate ? followUpDate.toISOString() : null,
        companyWebsite: val('companyWebsite') || null,
        industry: val('industry') || null,
        budgetBracket: val('budgetBracket') || null,
        notes: val('notes') || null,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      router.refresh();
      onSuccess?.(result.data.lead_id ?? null);
    } catch (err) {
      console.error(
        '[inquiries] Promotion request could not complete',
        err instanceof Error ? err.name : 'Unknown',
      );
      setError('Could not promote this inquiry. Refresh and try again.');
    } finally {
      lock.current = false;
      setPending(false);
      onPending?.(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void handlePromote(event)}
      className={styles.promoteForm}
      aria-busy={pending}
    >
      <fieldset disabled={pending}>
        <div className={styles.formGrid}>
          <label>
            Pipeline stage
            <select name="stageName" defaultValue={availableStages[0]?.name ?? 'New'}>
              {availableStages.map((stage) => (
                <option key={stage.id} value={stage.name}>
                  {stage.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Priority
            <select name="priority" defaultValue={inquiry.priority ?? 'Medium'}>
              {INQUIRY_PRIORITIES.map((priority) => (
                <option key={priority} value={priority}>
                  {priority}
                </option>
              ))}
            </select>
          </label>
          {canViewFinancials && (
            <label>
              Expected deal value (INR)
              <input
                type="number"
                name="expectedValue"
                min="0"
                step="1000"
                defaultValue={inquiry.expected_value ?? 0}
              />
            </label>
          )}
          <label>
            Assigned owner
            <select name="assignedTo" defaultValue={inquiry.assigned_to ?? ''}>
              <option value="">Unassigned</option>
              {inquiry.assigned_to && !hasOwnerOption && (
                <option value={inquiry.assigned_to}>Current owner</option>
              )}
              {owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Next follow-up
            <input type="datetime-local" name="nextFollowUp" />
          </label>
          <label>
            Budget bracket
            <input
              name="budgetBracket"
              maxLength={100}
              defaultValue={inquiry.budget ?? ''}
              placeholder="e.g. INR 15,00,000 - 30,00,000"
            />
          </label>
          <label>
            Company website
            <input
              name="companyWebsite"
              maxLength={255}
              defaultValue={inquiry.company_website ?? ''}
              placeholder="https://company.com"
            />
          </label>
          <label>
            Industry
            <input
              name="industry"
              maxLength={100}
              defaultValue={inquiry.industry ?? ''}
              placeholder="e.g. Hospitality, Fintech"
            />
          </label>
          <label className={styles.wide}>
            Qualification notes
            <textarea
              name="notes"
              rows={3}
              maxLength={4000}
              defaultValue={inquiry.summary ?? ''}
            />
          </label>
        </div>
      </fieldset>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <div className={styles.promoteActions}>
        {onCancel && (
          <button
            type="button"
            className={styles.secondary}
            onClick={onCancel}
            disabled={pending}
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          className={styles.convertPrimaryBtn}
          disabled={pending}
        >
          {pending ? 'Qualifying...' : 'Qualify & Convert to Lead'}
        </button>
      </div>
    </form>
  );
}

/** Modal wrapper allowing staff to qualify & promote an inquiry directly from the inbox list. */
export function QualifyPromoteModal({
  inquiry,
  owners,
  stages,
  canViewFinancials,
  onClose,
  onPromoted,
}: {
  inquiry: InquiryRow | null;
  owners: OwnerOption[];
  stages: FunnelStageOption[];
  canViewFinancials: boolean;
  onClose: () => void;
  onPromoted: (leadId: string | null) => void;
}) {
  const headingId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (inquiry && !el.open) {
      el.showModal();
    } else if (!inquiry && el.open) {
      el.close();
    }
  }, [inquiry]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={headingId}
      className={styles.dialog}
      onClose={() => {
        setPending(false);
        onClose();
      }}
      onCancel={(event) => {
        if (pending) event.preventDefault();
      }}
    >
      <header className={styles.dialogHeader}>
        <div>
          <h2 id={headingId}>
            Qualify & Convert{inquiry ? `: ${inquiry.company || inquiry.name}` : ''}
          </h2>
          {inquiry && (
            <p className={styles.dialogSubtitle}>
              {inquiry.inquiry_ref}
              {inquiry.email ? ` | ${inquiry.email}` : ''}
            </p>
          )}
        </div>
        <button
          type="button"
          className={styles.close}
          disabled={pending}
          onClick={() => {
            if (!pending) onClose();
          }}
          aria-label="Close qualification dialog"
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </header>
      {inquiry && (
        <div className={styles.dialogBody}>
          <QualifyPromoteForm
            inquiry={inquiry}
            owners={owners}
            stages={stages}
            canViewFinancials={canViewFinancials}
            onPending={setPending}
            onCancel={() => {
              if (!pending) onClose();
            }}
            onSuccess={(leadId) => {
              onClose();
              onPromoted(leadId);
            }}
          />
        </div>
      )}
    </dialog>
  );
}

/** Logs an outreach touchpoint on an inquiry, stamping SLA first response and syncing to linked lead activity. */
export function LogTouchpointPanel({
  inquiryId,
  defaultChannel = 'call',
}: {
  inquiryId: string;
  defaultChannel?: InquiryTouchpointChannel;
}) {
  const router = useRouter();
  const lock = useRef(false);
  const [channel, setChannel] = useState<InquiryTouchpointChannel>(defaultChannel);
  const [summary, setSummary] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function submitTouchpoint(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    if (!summary.trim()) {
      setError('Enter touchpoint notes before saving.');
      return;
    }
    lock.current = true;
    setPending(true);
    setError('');
    setNotice('');
    try {
      const result = await logInquiryTouchpointAction({
        inquiryId,
        channel,
        summary: summary.trim(),
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      setSummary('');
      setNotice('Touchpoint logged and SLA updated.');
      router.refresh();
    } catch (err) {
      console.error(
        '[inquiries] Touchpoint request failed',
        err instanceof Error ? err.name : 'Unknown',
      );
      setError('Could not log touchpoint. Try again.');
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submitTouchpoint(event)}
      className={styles.touchpointForm}
      aria-busy={pending}
    >
      <div className={styles.touchpointChannels} role="group" aria-label="Touchpoint channel">
        {(Object.entries(TOUCHPOINT_CHANNEL_LABELS) as [InquiryTouchpointChannel, string][]).map(
          ([value, label]) => (
            <button
              key={value}
              type="button"
              className={
                channel === value ? styles.channelChipActive : styles.channelChip
              }
              aria-pressed={channel === value}
              disabled={pending}
              onClick={() => setChannel(value)}
            >
              {label}
            </button>
          ),
        )}
      </div>
      <label className={styles.touchpointLabel}>
        Touchpoint notes
        <textarea
          value={summary}
          onChange={(event) => setSummary(event.target.value)}
          rows={3}
          required
          maxLength={2000}
          disabled={pending}
          placeholder="Summarize discovery call, WhatsApp outreach, or follow-up response..."
        />
      </label>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className={styles.successNotice}>
          {notice}
        </p>
      )}
      <button type="submit" className={styles.primaryHeaderBtn} disabled={pending}>
        {pending ? 'Logging...' : 'Log touchpoint'}
      </button>
    </form>
  );
}
