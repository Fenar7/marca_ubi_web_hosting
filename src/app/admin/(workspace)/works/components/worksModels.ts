import { isCrmWriteRole } from '@/app/lib/team-permissions-config';
import type {
  ClientWorkDeliveryStage,
  ClientWorkHealthStatus,
  ClientWorkItem,
} from '@/types/crm';
import styles from '../WorksWorkspaceClient.module.scss';

export type WorksViewMode = 'table' | 'board' | 'accounts';

export type WorksKpiFilter = 'all' | 'attention' | 'due_soon' | 'value';

export type WorksSortMode = 'updated_desc' | 'delivery_asc' | 'value_desc' | 'created_desc';

export interface WorksStaffMember {
  id: string;
  full_name: string;
  role?: string;
}

export interface AvailableLeadOption {
  id: string;
  lead_code: string;
  name: string;
  company: string | null;
  service_category: string | null;
  expected_value: number | null;
  assigned_to: string | null;
  status_name: string | null;
  is_converted: boolean;
}

export const WORK_STAGES: ReadonlyArray<{
  key: ClientWorkDeliveryStage;
  label: string;
  shortLabel: string;
}> = [
  { key: 'kickoff', label: 'Kickoff', shortLabel: 'Kickoff' },
  { key: 'strategy', label: 'Strategy', shortLabel: 'Strategy' },
  { key: 'design_ui_ux', label: 'Design', shortLabel: 'Design' },
  { key: 'development', label: 'Development', shortLabel: 'Development' },
  { key: 'review_qa', label: 'QA & Review', shortLabel: 'QA & Review' },
  { key: 'delivered', label: 'Delivered', shortLabel: 'Delivered' },
];

export const HEALTH_LABELS: Record<ClientWorkHealthStatus, string> = {
  on_track: 'On track',
  at_risk: 'At risk',
  blocked: 'Blocked',
  completed: 'Completed',
};

export const HEALTH_CLASS_MAP: Record<ClientWorkHealthStatus, string> = {
  on_track: styles.healthOnTrack,
  at_risk: styles.healthAtRisk,
  blocked: styles.healthBlocked,
  completed: styles.healthCompleted,
};

export function getUpsellHref(accountName: string): string {
  return `/admin/leads?action=new&company=${encodeURIComponent(accountName)}`;
}

export const HEALTH_FILTER_OPTIONS: ReadonlyArray<{
  key: string;
  label: string;
}> = [
  { key: 'all', label: 'All health statuses' },
  { key: 'attention', label: 'Needs attention (At risk + Blocked)' },
  { key: 'on_track', label: 'On track' },
  { key: 'at_risk', label: 'At risk' },
  { key: 'blocked', label: 'Blocked' },
  { key: 'completed', label: 'Completed' },
];

const UTC_DATE_FORMAT = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

const DATETIME_FORMAT = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** Formats YYYY-MM-DD or ISO timestamps in UTC so date-only deadlines do not shift across timezones. */
export function formatWorkDate(value: string | null | undefined, fallback = 'Not recorded'): string {
  if (!value) return fallback;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return fallback;
  return UTC_DATE_FORMAT.format(date);
}

export function formatWorkDateTime(value: string | null | undefined): string {
  if (!value) return 'Unknown time';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Unknown time';
  return DATETIME_FORMAT.format(date);
}

/** Converts ISO or YYYY-MM-DD strings into YYYY-MM-DD for HTML date inputs. */
export function toDateInputValue(value: string | null | undefined): string {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
}

/** Evaluates whether the caller can edit a project's delivery data based on role and assigned leads. */
export function canEditWorkItem(
  work: ClientWorkItem,
  userRole?: string,
  userId?: string
): boolean {
  if (!isCrmWriteRole(userRole)) return false;
  if (userRole === 'admin' || userRole === 'sales_manager') return true;
  if (!userId) return false;
  return (
    work.account_lead_id === userId ||
    work.creative_lead_id === userId ||
    work.tech_lead_id === userId
  );
}

/** Returns true when a non-delivered project is overdue or due within the next 14 days. */
export function isDueSoonOrOverdue(work: ClientWorkItem, referenceMs: number | null): boolean {
  if (!work.target_delivery_date || work.delivery_stage === 'delivered' || work.archived_at) {
    return false;
  }
  const targetMs = Date.parse(work.target_delivery_date);
  if (!Number.isFinite(targetMs) || referenceMs === null) return false;
  const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
  return targetMs <= referenceMs + fourteenDaysMs;
}

export function isOverdueWork(work: ClientWorkItem, referenceMs: number | null): boolean {
  if (!work.target_delivery_date || work.delivery_stage === 'delivered' || work.archived_at) {
    return false;
  }
  const targetMs = Date.parse(work.target_delivery_date);
  if (!Number.isFinite(targetMs) || referenceMs === null) return false;
  return targetMs < referenceMs - 24 * 60 * 60 * 1000;
}

export function getStageLabel(stage: ClientWorkDeliveryStage): string {
  return WORK_STAGES.find((s) => s.key === stage)?.label ?? stage;
}

export function getMilestoneStats(work: ClientWorkItem): {
  total: number;
  completed: number;
  inProgress: number;
  percent: number;
} {
  const total = work.milestones.length;
  if (total === 0) {
    return { total: 0, completed: 0, inProgress: 0, percent: 0 };
  }
  const completed = work.milestones.filter((m) => m.status === 'completed').length;
  const inProgress = work.milestones.filter((m) => m.status === 'in_progress').length;
  const percent = Math.round((completed / total) * 100);
  return { total, completed, inProgress, percent };
}
