export const INQUIRY_PATH = '/admin/ingestion';

export const ORIGIN_LABELS = {
  contact: 'Contact form',
  start_project: 'Start Project',
  chat_pod: 'Chat Pod',
  manual: 'Manual',
  website: 'Website form',
} as const;

export const CHANNEL_LABELS = {
  email: 'Email',
  phone: 'Phone',
  referral: 'Referral',
  in_person: 'In person',
  other: 'Other',
} as const;

export const STATE_LABELS = {
  new: 'Needs review',
  reviewed: 'Reviewed',
  closed: 'Closed',
} as const;

export const PRIORITY_LABELS = {
  Low: 'Low',
  Medium: 'Medium',
  High: 'High',
  Critical: 'Critical',
} as const;

export const PREFERRED_CHANNEL_LABELS = {
  Email: 'Email',
  Phone: 'Phone',
  WhatsApp: 'WhatsApp',
  Meeting: 'Meeting',
  Any: 'Any',
} as const;

export const TOUCHPOINT_CHANNEL_LABELS = {
  call: 'Call',
  email: 'Email',
  whatsapp: 'WhatsApp',
  meeting: 'Meeting',
  note: 'Internal note',
} as const;

export type InquiryOrigin = keyof typeof ORIGIN_LABELS;
export type InquiryChannel = keyof typeof CHANNEL_LABELS;
export type InquiryState = keyof typeof STATE_LABELS;
export type InquiryPriority = keyof typeof PRIORITY_LABELS;
export type InquiryPreferredChannel = keyof typeof PREFERRED_CHANNEL_LABELS;
export type InquiryTouchpointChannel = keyof typeof TOUCHPOINT_CHANNEL_LABELS;
export type ChannelScope = 'all' | 'website' | 'manual';
export type RecordScope = '' | 'all';

export interface InquiryRow {
  id: string;
  inquiry_ref: string;
  origin: InquiryOrigin;
  original_channel?: string | null;
  received_at: string;
  sla_due_at: string | null;
  first_responded_at: string | null;
  name: string;
  company: string | null;
  email?: string | null;
  phone?: string | null;
  service_category: string | null;
  preferred_channel: InquiryPreferredChannel | null;
  expected_value?: number | null;
  priority: InquiryPriority | null;
  state: InquiryState;
  assigned_to: string | null;
  lead_id: string | null;
  linked_lead_ref?: string | null;
  is_historical: boolean;
  test_batch?: string | null;
  summary?: string | null;
  updated_at: string;
  close_reason?: string | null;
  matching_lead_count?: number;
  matching_peer_inquiry_count?: number;
}

export interface InquiryDetail extends InquiryRow {
  original_channel: string | null;
  email: string | null;
  phone: string | null;
  summary: string | null;
  lead_id: string | null;
  has_link: boolean;
  updated_at: string;
  timeline: string | null;
  budget: string | null;
  company_website: string | null;
  industry: string | null;
  close_reason: string | null;
  archived_at: string | null;
}

export interface OwnerOption {
  id: string;
  name: string;
}

export interface FunnelStageOption {
  id: string;
  name: string;
  bucket: string;
}

/** Mirror inquiry_staff_role for the picker; the database authorizes every assignment. */
export function canAssignInquiryOwner(
  role: string,
  allowedTabs: unknown,
): boolean {
  if (role === 'admin') return true;
  if (role !== 'sales_manager' && role !== 'sales_executive') return false;
  return Array.isArray(allowedTabs) && allowedTabs.length > 0
    ? allowedTabs.includes('ingestion')
    : role === 'sales_manager';
}

export interface LeadMatch {
  id: string;
  lead_ref: string;
  name: string;
  company: string | null;
}

export type InboxQuery = Record<string, string | string[] | undefined>;

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_STAMP =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

const filterKeys = [
  'channel',
  'origin',
  'originalChannel',
  'state',
  'sla',
  'owner',
  'q',
  'from',
  'to',
  'window',
  'scope',
  'live',
  'sort',
  'before',
  'after',
  'inquiry',
] as const;
type FilterKey = (typeof filterKeys)[number];

export interface InquiryCursor {
  stamp: string;
  id: string;
}

export function isInquiryId(value: string): boolean {
  return UUID.test(value);
}

function isCalendarDay(value: string): boolean {
  return (
    ISO_DATE.test(value) &&
    value.slice(0, 4) !== '0000' &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}

/** Keep Postgres timestamp precision in both cursor predicates to avoid skipping sub-millisecond ties. */
export function parseCursor(value: string): InquiryCursor | null {
  if (value.length > 80) return null;
  const [stamp, id, extra] = value.split('~');
  if (
    extra !== undefined ||
    !stamp ||
    !id ||
    !UUID.test(id) ||
    !ISO_STAMP.test(stamp) ||
    !isCalendarDay(stamp.slice(0, 10)) ||
    !Number.isFinite(Date.parse(stamp))
  )
    return null;
  return { stamp, id };
}

export function inquiryCursor(row: InquiryRow): string {
  return row.received_at + '~' + row.id;
}

const getValue = (query: InboxQuery, key: FilterKey | 'test'): string => {
  const value = query[key];
  return typeof value === 'string' ? value : '';
};

/** URL filters are allowlisted before they cross the PostgREST grammar boundary. */
export function readInboxFilters(query: InboxQuery) {
  const channelValue = getValue(query, 'channel');
  const channel: ChannelScope =
    channelValue === 'website' || channelValue === 'manual'
      ? channelValue
      : 'all';
  const originValue = getValue(query, 'origin');
  const origin =
    Object.hasOwn(ORIGIN_LABELS, originValue) &&
    (channel === 'all' || (channel === 'manual') === (originValue === 'manual'))
      ? (originValue as InquiryOrigin)
      : '';
  const origChannelValue = getValue(query, 'originalChannel');
  const originalChannel = Object.hasOwn(CHANNEL_LABELS, origChannelValue)
    ? (origChannelValue as InquiryChannel)
    : '';
  const stateValue = getValue(query, 'state');
  const state =
    Object.hasOwn(STATE_LABELS, stateValue) || stateValue === 'open'
      ? (stateValue as InquiryState | 'open')
      : '';
  const slaValue = getValue(query, 'sla');
  const sla = slaValue === 'attention' ? 'attention' : '';
  const ownerValue = getValue(query, 'owner');
  const owner =
    ownerValue === 'unassigned' || isInquiryId(ownerValue) ? ownerValue : '';
  const q = getValue(query, 'q')
    .slice(0, 100)
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}@+.\-\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const fromValue = getValue(query, 'from');
  const toValue = getValue(query, 'to');
  const from = isCalendarDay(fromValue) ? fromValue : '';
  const to = isCalendarDay(toValue) && toValue !== '9999-12-31' ? toValue : '';
  const window = getValue(query, 'window') === 'day' ? 'day' : '';
  const live = getValue(query, 'live') === '1' ? '1' : '';
  const scopeValue = getValue(query, 'scope');
  const testValue = getValue(query, 'test');
  const scope: RecordScope =
    live !== '1' && (scopeValue === 'all' || testValue === '1') ? 'all' : '';
  const sort = getValue(query, 'sort') === 'oldest' ? 'oldest' : 'newest';
  const inquiry = getValue(query, 'inquiry');
  return {
    channel,
    origin,
    originalChannel,
    state,
    sla,
    owner,
    q,
    from,
    to,
    window,
    scope,
    live,
    sort,
    before: parseCursor(getValue(query, 'before')),
    after: parseCursor(getValue(query, 'after')),
    inquiry: isInquiryId(inquiry) ? inquiry : '',
  } as const;
}

export type InboxFilters = ReturnType<typeof readInboxFilters>;

/** One canonical URL preserves filters between detail and list, while filter changes discard cursors. */
export function inboxHref(
  filters: InboxFilters,
  overrides: Partial<Record<FilterKey, string | null>> = {},
): string {
  const parameters = new URLSearchParams();
  for (const key of filterKeys) {
    if (key in overrides) {
      const value = overrides[key];
      if (value) parameters.set(key, value);
    } else if (key === 'before' || key === 'after') {
      const cursor = filters[key];
      if (cursor) parameters.set(key, cursor.stamp + '~' + cursor.id);
    } else {
      const value = filters[key];
      if (value && value !== 'all' && value !== 'newest')
        parameters.set(key, value);
      if (key === 'scope' && value === 'all') {
        parameters.set('scope', 'all');
      }
    }
  }
  const search = parameters.toString();
  return search ? INQUIRY_PATH + '?' + search : INQUIRY_PATH;
}

export function ownerLabel(id: string | null, owners: OwnerOption[]): string {
  if (!id) return 'Unassigned';
  return owners.find((owner) => owner.id === id)?.name ?? 'Assigned';
}

const istFullFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

const istShortFormat = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata',
});

/** Formats timestamps in agency IST (`Asia/Kolkata`) instead of raw UTC. */
export function receivedLabel(stamp: string): string {
  const date = new Date(stamp);
  return Number.isFinite(date.getTime())
    ? `${istFullFormat.format(date)} IST`
    : 'Time unavailable';
}

export function receivedShortLabel(stamp: string): string {
  const date = new Date(stamp);
  return Number.isFinite(date.getTime())
    ? istShortFormat.format(date)
    : 'Time unavailable';
}

/** Deterministic relative age string anchored to server render time (`nowMs`) to prevent hydration drift. */
export function relativeAgeLabel(stamp: string, nowMs: number): string {
  const targetMs = Date.parse(stamp);
  if (!Number.isFinite(targetMs)) return '';
  const diffMins = Math.floor((nowMs - targetMs) / 60_000);
  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays <= 14) return `${diffDays}d ago`;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(targetMs));
}

export function slaDueSoonWindowMinutes(slaMinutes: number): number {
  return Math.max(15, Math.round(slaMinutes * 0.25));
}

export function slaAttentionThresholdIso(nowMs: number, slaMinutes: number): string {
  const windowMs = slaDueSoonWindowMinutes(slaMinutes) * 60_000;
  return new Date(nowMs + windowMs).toISOString();
}

export type SlaBadgeState = 'breached' | 'due_soon' | 'on_track' | 'responded' | 'closed';

export interface SlaStatus {
  state: SlaBadgeState;
  label: string;
  detail: string;
}

function formatDurationMinutes(absMins: number): string {
  if (absMins < 60) return `${Math.max(1, absMins)}m`;
  const hrs = Math.floor(absMins / 60);
  const mins = absMins % 60;
  if (hrs < 24) return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
  const days = Math.floor(hrs / 24);
  return `${days}d`;
}

/**
 * Computes SLA telemetry for an inquiry row using the server-anchored clock (`nowMs`)
 * and agency `lead_response_sla_minutes` threshold.
 */
export function computeSlaStatus(
  row: Pick<InquiryRow, 'state' | 'first_responded_at' | 'sla_due_at'>,
  nowMs: number,
  slaMinutes: number,
): SlaStatus {
  if (row.first_responded_at) {
    return {
      state: 'responded',
      label: 'Responded',
      detail: receivedShortLabel(row.first_responded_at),
    };
  }
  if (row.state === 'closed') {
    return {
      state: 'closed',
      label: 'Closed',
      detail: 'No response needed',
    };
  }
  if (row.state === 'reviewed') {
    return {
      state: 'responded',
      label: 'Responded',
      detail: 'Reviewed',
    };
  }
  if (!row.sla_due_at) {
    return {
      state: 'on_track',
      label: 'On track',
      detail: `${slaMinutes}m target`,
    };
  }
  const dueMs = Date.parse(row.sla_due_at);
  if (!Number.isFinite(dueMs)) {
    return { state: 'on_track', label: 'On track', detail: '' };
  }
  const diffMins = Math.round((dueMs - nowMs) / 60_000);
  if (diffMins <= 0) {
    return {
      state: 'breached',
      label: 'SLA Breached',
      detail: `${formatDurationMinutes(Math.abs(diffMins))} overdue`,
    };
  }
  if (diffMins <= slaDueSoonWindowMinutes(slaMinutes)) {
    return {
      state: 'due_soon',
      label: 'Due soon',
      detail: `${formatDurationMinutes(diffMins)} left`,
    };
  }
  return {
    state: 'on_track',
    label: 'On track',
    detail: `${formatDurationMinutes(diffMins)} left`,
  };
}
