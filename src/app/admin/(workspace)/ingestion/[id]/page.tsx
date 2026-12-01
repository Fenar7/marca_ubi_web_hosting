import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/app/lib/supabase/server';
import { getCrmDirectoryListWithMeta } from '@/app/admin/lib/crmDirectory';
import { dashboardFeature } from '@/app/admin/lib/dashboardContracts';
import { formatCrmCurrency } from '@/app/admin/lib/currency';
import { ROLE_DEFAULT_TABS, type CrmUserRole } from '@/types/crm';
import {
  CHANNEL_LABELS,
  INQUIRY_PATH,
  ORIGIN_LABELS,
  STATE_LABELS,
  TOUCHPOINT_CHANNEL_LABELS,
  canAssignInquiryOwner,
  computeSlaStatus,
  inboxHref,
  isInquiryId,
  ownerLabel,
  readInboxFilters,
  receivedLabel,
  relativeAgeLabel,
  type FunnelStageOption,
  type InquiryDetail,
  type InquiryTouchpointChannel,
  type OwnerOption,
} from '../inquiryView';
import { ContactActionBar, DetailManagement } from './DetailManagement';
import styles from './detail.module.scss';

const BASE_DETAIL_FIELDS =
  'id,inquiry_ref,origin,original_channel,received_at,sla_due_at,first_responded_at,name,company,email,phone,service_category,preferred_channel,priority,summary,state,assigned_to,is_historical,lead_id,updated_at,close_reason,archived_at,test_batch,timeline:brief->>timeline,budget:brief->>budget,company_website:brief->>website,industry:brief->>industry';

type DetailRow = Omit<InquiryDetail, 'has_link'> & { test_batch: string | null };

interface ActivityMetadata {
  state?: string;
  prev_state?: string;
  assigned_to?: string | null;
  prev_assigned_to?: string | null;
  close_reason?: string | null;
  lead_ref?: string | null;
  stage_name?: string | null;
  channel?: string | null;
  summary?: string | null;
  action?: string | null;
  outcome?: string | null;
}

interface ActivityRecord {
  id: string;
  event_type: string;
  created_at: string;
  actor_id: string | null;
  metadata: ActivityMetadata | null;
}

interface Props {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returnTo?: string | string[] }>;
}

/** Regenerates the back link from the list's allowlisted filters. Never navigates to an arbitrary URL. */
function backHref(returnTo: string | string[] | undefined, id: string) {
  if (typeof returnTo !== 'string' || returnTo.length > 2048) return INQUIRY_PATH;
  const [path, query] = returnTo.split('#', 1)[0].split('?', 2);
  if (path !== INQUIRY_PATH) return INQUIRY_PATH;
  const filters = readInboxFilters(Object.fromEntries(new URLSearchParams(query)));
  return inboxHref(filters, { inquiry: null }) + '#inquiry-open-' + id;
}

function formatEventEntry(
  event: ActivityRecord,
  people: OwnerOption[],
): { title: string; detail: string | null } {
  const meta = event.metadata ?? {};
  switch (event.event_type) {
    case 'received':
      return { title: 'Inquiry received', detail: null };
    case 'backfilled':
      return { title: 'Imported from CRM', detail: null };
    case 'linked':
      return {
        title:
          meta.outcome === 'created'
            ? 'Lead created and linked'
            : 'Linked to existing lead',
        detail: meta.lead_ref ? `Lead ${meta.lead_ref}` : null,
      };
    case 'unlinked':
      return { title: 'Lead unlinked', detail: 'Returned to review queue' };
    case 'promoted': {
      const assignee = meta.assigned_to
        ? ownerLabel(meta.assigned_to, people)
        : null;
      const parts = [
        meta.lead_ref ? `Lead ${meta.lead_ref}` : null,
        meta.stage_name ? `Stage: ${meta.stage_name}` : null,
        assignee ? `Owner: ${assignee}` : null,
      ].filter(Boolean);
      return {
        title: 'Promoted to pipeline lead',
        detail: parts.length > 0 ? parts.join(' | ') : null,
      };
    }
    case 'assigned': {
      const nextOwner = ownerLabel(meta.assigned_to ?? null, people);
      return {
        title: `Assigned to ${nextOwner}`,
        detail: meta.prev_assigned_to
          ? `Previously ${ownerLabel(meta.prev_assigned_to, people)}`
          : null,
      };
    }
    case 'triaged': {
      const stateTitle =
        meta.state === 'closed'
          ? 'Inquiry closed'
          : meta.state === 'reviewed'
            ? 'Marked reviewed'
            : meta.state === 'new'
              ? 'Saved as needs review'
              : 'Inquiry triaged';
      const detailParts = [
        meta.assigned_to !== undefined &&
        meta.assigned_to !== meta.prev_assigned_to
          ? `Owner: ${ownerLabel(meta.assigned_to ?? null, people)}`
          : null,
        meta.close_reason ? `Reason: ${meta.close_reason}` : null,
      ].filter(Boolean);
      return {
        title: stateTitle,
        detail: detailParts.length > 0 ? detailParts.join(' | ') : null,
      };
    }
    case 'bulk_triaged': {
      const actionMap: Record<string, string> = {
        assign: 'Bulk assigned',
        mark_reviewed: 'Bulk marked reviewed',
        close: 'Bulk closed',
        archive_test: 'Test record archived',
      };
      const title =
        (meta.action && actionMap[meta.action]) || 'Bulk triage applied';
      const detail =
        meta.action === 'assign'
          ? `Owner: ${ownerLabel(meta.assigned_to ?? null, people)}`
          : meta.close_reason
            ? `Reason: ${meta.close_reason}`
            : null;
      return { title, detail };
    }
    case 'touchpoint_logged': {
      const channelKey = meta.channel as InquiryTouchpointChannel | undefined;
      const channelLabel =
        channelKey && Object.hasOwn(TOUCHPOINT_CHANNEL_LABELS, channelKey)
          ? TOUCHPOINT_CHANNEL_LABELS[channelKey]
          : 'Touchpoint';
      return {
        title: `${channelLabel} touchpoint logged`,
        detail: meta.summary ?? null,
      };
    }
    default:
      return { title: 'Inquiry updated', detail: null };
  }
}

/**
 * Inquiry Detail Command View (/admin/ingestion/[id]).
 * Reads detail and audit timeline through the caller's RLS scope; missing/restricted IDs return 404.
 */
export default async function InquiryDetailPage({ params, searchParams }: Props) {
  const [{ id }, query, supabase] = await Promise.all([
    params,
    searchParams,
    createClient(),
  ]);
  if (!isInquiryId(id)) notFound();

  const back = backHref(query.returnTo, id);
  const detailHref =
    INQUIRY_PATH +
    '/' +
    id +
    (typeof query.returnTo === 'string' && query.returnTo.length <= 2048
      ? '?returnTo=' + encodeURIComponent(back.split('#')[0])
      : '');

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/admin/login?next=' + encodeURIComponent(detailHref));

  const [profileResult, settingsResult] = await Promise.all([
    supabase
      .from('profiles')
      .select('role,status,allowed_tabs,feature_permissions')
      .eq('id', user.id)
      .maybeSingle(),
    supabase
      .from('agency_settings')
      .select('lead_response_sla_minutes')
      .limit(1)
      .maybeSingle(),
  ]);

  if (profileResult.error) {
    console.error('[inquiries] Profile lookup failed', profileResult.error.code);
    return (
      <div className={styles.detail}>
        <Link className={styles.back} href={back}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
          <span>Back to Inquiries</span>
        </Link>
        <section className={styles.surface} role="alert">
          <h1>Inquiry unavailable</h1>
          <p>
            Workspace permissions could not be verified right now. Try again in
            a moment.
          </p>
          <div className={styles.errorActions}>
            <Link href={detailHref} className={styles.leadCardLink}>
              Retry
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const profile = profileResult.data;
  if (!profile || profile.status !== 'active') {
    redirect('/admin/login?error=account_suspended');
  }

  const role = profile.role as CrmUserRole;
  const tabs = profile.allowed_tabs as string[] | null;
  const hasTab = (tab: 'ingestion' | 'leads') =>
    role === 'admin' ||
    (tabs?.length
      ? tabs.includes(tab)
      : Boolean(ROLE_DEFAULT_TABS[role]?.[tab]));
  if (!hasTab('ingestion')) redirect('/admin?error=unauthorized_role_access');

  const canManageAll = role === 'admin' || role === 'sales_manager';
  const canOpenLead = hasTab('leads');
  const canViewFinancials = dashboardFeature(
    role,
    profile.feature_permissions,
    'can_view_financials',
  );

  const detailFields = canViewFinancials
    ? `${BASE_DETAIL_FIELDS},expected_value`
    : BASE_DETAIL_FIELDS;

  const [record, activity, directoryResult, eligibility, stagesResult] =
    await Promise.all([
      supabase.from('inquiries').select(detailFields).eq('id', id).maybeSingle(),
      supabase
        .from('inquiry_activity')
        .select('id,event_type,created_at,actor_id,metadata')
        .eq('inquiry_id', id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(100),
      getCrmDirectoryListWithMeta(
        supabase,
        ['admin', 'sales_manager', 'sales_executive'],
        role,
      ),
      canManageAll
        ? supabase
            .from('profiles')
            .select('id,role,allowed_tabs')
            .eq('status', 'active')
        : null,
      canOpenLead
        ? supabase
            .from('funnel_statuses')
            .select('id,name,bucket')
            .eq('is_active', true)
            .in('bucket', ['open', 'potential'])
            .order('sort_order', { ascending: true })
        : null,
    ]);

  if (record.error) {
    console.error('[inquiries] Detail query failed', { code: record.error.code });
    return (
      <div className={styles.detail}>
        <Link className={styles.back} href={back}>
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
          <span>Back to Inquiries</span>
        </Link>
        <section className={styles.surface} role="alert">
          <h1>Inquiry unavailable</h1>
          <p>The inquiry could not be loaded right now.</p>
          <div className={styles.errorActions}>
            <Link href={detailHref} className={styles.leadCardLink}>
              Try again
            </Link>
          </div>
        </section>
      </div>
    );
  }
  if (!record.data) notFound();

  const inquiry = record.data as unknown as DetailRow;
  const canUpdateInquiry =
    canManageAll ||
    (role === 'sales_executive' && inquiry.assigned_to === user.id);
  const canResolve = canUpdateInquiry && canOpenLead;

  const wantLeadOwner = canManageAll && Boolean(inquiry.lead_id);
  const linkedLead =
    inquiry.lead_id && (canOpenLead || wantLeadOwner)
      ? await supabase
          .from('leads')
          .select('id,lead_id,assigned_to')
          .eq('id', inquiry.lead_id)
          .maybeSingle()
      : null;

  const lead = canOpenLead ? linkedLead?.data : null;
  const people = directoryResult.members.map(({ id: personId, full_name }) => ({
    id: personId,
    name: full_name,
  }));

  const eligible = new Set(
    (eligibility?.data ?? [])
      .filter(
        ({ id: ownerId, role: ownerRole, allowed_tabs }) =>
          canAssignInquiryOwner(ownerRole, allowed_tabs) &&
          (!inquiry.lead_id ||
            ownerRole !== 'sales_executive' ||
            ownerId === linkedLead?.data?.assigned_to),
      )
      .map(({ id: ownerId }) => ownerId),
  );

  const detail: InquiryDetail = {
    ...inquiry,
    expected_value: canViewFinancials ? (inquiry.expected_value ?? null) : null,
    lead_id: lead?.id ?? null,
    linked_lead_ref: lead?.lead_id ?? null,
    has_link: Boolean(inquiry.lead_id),
  };

  const manualChannel =
    inquiry.original_channel &&
    Object.hasOwn(CHANNEL_LABELS, inquiry.original_channel)
      ? CHANNEL_LABELS[inquiry.original_channel as keyof typeof CHANNEL_LABELS]
      : null;

  const slaMinutes = Math.max(
    5,
    Number(settingsResult.data?.lead_response_sla_minutes ?? 60),
  );
  const now = new Date();
  const nowMs = now.getTime();
  const sla = computeSlaStatus(detail, nowMs, slaMinutes);

  const funnelStages: FunnelStageOption[] = (stagesResult?.data ?? []).map(
    (stage) => ({
      id: stage.id,
      name: stage.name,
      bucket: stage.bucket,
    }),
  );

  const activityRows = (activity.data ?? []) as unknown as ActivityRecord[];

  return (
    <div className={styles.detail}>
      <Link className={styles.back} href={back}>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="15 18 9 12 15 6" />
        </svg>
        <span>Back to Inquiries</span>
      </Link>

      <header className={styles.heading}>
        <div className={styles.headingTop}>
          <span className={styles.refMono}>{inquiry.inquiry_ref}</span>
          <span className={styles.badge} data-state={inquiry.state}>
            {STATE_LABELS[inquiry.state]}
          </span>
          <span className={styles.slaBadge} data-sla={sla.state}>
            {sla.label}
            {sla.detail ? ` (${sla.detail})` : ''}
          </span>
          {inquiry.priority && (
            <span
              className={styles.priorityBadge}
              data-priority={inquiry.priority}
            >
              {inquiry.priority} priority
            </span>
          )}
          {inquiry.test_batch && <span className={styles.testBadge}>Test</span>}
        </div>
        <h1>{inquiry.company || inquiry.name}</h1>
        <p className={styles.headingMeta}>
          <span>
            {ORIGIN_LABELS[inquiry.origin]}
            {inquiry.origin === 'manual' && manualChannel
              ? ` | ${manualChannel}`
              : ''}
          </span>
          <time
            dateTime={inquiry.received_at}
            title={receivedLabel(inquiry.received_at)}
          >
            {relativeAgeLabel(inquiry.received_at, nowMs)} (
            {receivedLabel(inquiry.received_at)})
          </time>
        </p>
      </header>

      <div className={styles.columns}>
        <div className={styles.reading}>
          <section className={styles.surface} aria-labelledby="inquiry-contact">
            <h2 id="inquiry-contact">Contact & Coordinates</h2>
            <dl className={styles.facts}>
              <dt>Contact name</dt>
              <dd>{inquiry.name}</dd>
              {inquiry.company && (
                <>
                  <dt>Company</dt>
                  <dd>{inquiry.company}</dd>
                </>
              )}
              {inquiry.email && (
                <>
                  <dt>Email</dt>
                  <dd>
                    <a href={'mailto:' + encodeURIComponent(inquiry.email)}>
                      {inquiry.email}
                    </a>
                  </dd>
                </>
              )}
              {inquiry.phone && (
                <>
                  <dt>Phone</dt>
                  <dd>
                    <a href={'tel:' + inquiry.phone.replace(/[^+\d]/g, '')}>
                      {inquiry.phone}
                    </a>
                  </dd>
                </>
              )}
              {inquiry.preferred_channel && (
                <>
                  <dt>Preferred</dt>
                  <dd>{inquiry.preferred_channel}</dd>
                </>
              )}
              {canViewFinancials &&
                typeof inquiry.expected_value === 'number' &&
                inquiry.expected_value > 0 && (
                  <>
                    <dt>Estimated value</dt>
                    <dd>{formatCrmCurrency(inquiry.expected_value)}</dd>
                  </>
                )}
            </dl>
            <ContactActionBar email={inquiry.email} phone={inquiry.phone} />
          </section>

          <section className={styles.surface} aria-labelledby="inquiry-brief">
            <h2 id="inquiry-brief">Original Inquiry Brief</h2>
            <p className={styles.brief}>
              {inquiry.summary || 'No brief recorded.'}
            </p>
            {(inquiry.service_category ||
              inquiry.timeline ||
              inquiry.budget ||
              inquiry.industry ||
              inquiry.company_website) && (
              <dl className={styles.briefFacts}>
                {inquiry.service_category && (
                  <div>
                    <dt>Service</dt>
                    <dd>{inquiry.service_category}</dd>
                  </div>
                )}
                {inquiry.timeline && (
                  <div>
                    <dt>Timeline</dt>
                    <dd>{inquiry.timeline}</dd>
                  </div>
                )}
                {inquiry.budget && (
                  <div>
                    <dt>Budget</dt>
                    <dd>{inquiry.budget}</dd>
                  </div>
                )}
                {inquiry.industry && (
                  <div>
                    <dt>Industry</dt>
                    <dd>{inquiry.industry}</dd>
                  </div>
                )}
                {inquiry.company_website && (
                  <div>
                    <dt>Website</dt>
                    <dd>{inquiry.company_website}</dd>
                  </div>
                )}
              </dl>
            )}
          </section>

          <section className={styles.surface} aria-labelledby="inquiry-activity">
            <h2 id="inquiry-activity">Activity & Audit Timeline</h2>
            {activity.error ? (
              <p>
                Activity could not be loaded.{' '}
                <Link href={detailHref}>Try again</Link>
              </p>
            ) : activityRows.length === 0 ? (
              <p>No activity recorded.</p>
            ) : (
              <ol className={styles.timeline}>
                {activityRows.map((event) => {
                  const formatted = formatEventEntry(event, people);
                  return (
                    <li key={event.id}>
                      <strong>{formatted.title}</strong>
                      {formatted.detail && (
                        <span className={styles.timelineDetail}>
                          {formatted.detail}
                        </span>
                      )}
                      <span className={styles.timelineMeta}>
                        {event.actor_id
                          ? ownerLabel(event.actor_id, people)
                          : 'System'}{' '}
                        |{' '}
                        <time
                          dateTime={event.created_at}
                          title={receivedLabel(event.created_at)}
                        >
                          {receivedLabel(event.created_at)}
                        </time>
                      </span>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        <aside className={styles.management} aria-labelledby="inquiry-management">
          <section className={styles.surface}>
            <h2 id="inquiry-management">Status & Assignment</h2>
            <dl className={styles.facts}>
              <dt>Status</dt>
              <dd>
                <span className={styles.badge} data-state={inquiry.state}>
                  {STATE_LABELS[inquiry.state]}
                </span>
              </dd>
              <dt>Owner</dt>
              <dd>{ownerLabel(inquiry.assigned_to, people)}</dd>
              <dt>SLA target</dt>
              <dd>
                <span className={styles.slaBadge} data-sla={sla.state}>
                  {sla.label}
                </span>
              </dd>
              {inquiry.state === 'closed' && inquiry.close_reason && (
                <>
                  <dt>Closure reason</dt>
                  <dd>{inquiry.close_reason}</dd>
                </>
              )}
              <dt>Linked lead</dt>
              <dd>
                {lead ? (
                  <Link href={'/admin/leads/' + lead.id}>{lead.lead_id}</Link>
                ) : inquiry.lead_id ? (
                  'Linked lead unavailable'
                ) : (
                  'Not linked'
                )}
              </dd>
            </dl>
            {canManageAll &&
              canOpenLead &&
              inquiry.test_batch &&
              !inquiry.lead_id && (
                <p className={styles.sectionHint}>
                  Lead conversion is disabled for test inquiries.
                </p>
              )}
          </section>

          {canUpdateInquiry && (
            <DetailManagement
              key={inquiry.id}
              detail={detail}
              owners={people.filter(({ id: ownerId }) =>
                canManageAll ? eligible.has(ownerId) : true,
              )}
              stages={funnelStages}
              canReassign={canManageAll}
              canResolve={canResolve}
              canUpdateInquiry={canUpdateInquiry}
              canViewFinancials={canViewFinancials}
            />
          )}
        </aside>
      </div>
    </div>
  );
}
