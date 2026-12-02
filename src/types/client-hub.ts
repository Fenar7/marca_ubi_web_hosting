/**
 * @file client-hub.ts
 * @description Canonical TypeScript domain contracts for the Marca Ubi Enterprise Client Hub
 *              (external portal, squad work members, tasks, channels, messages, voice notes,
 *              Google Drive embeds, DLP telemetry, and escalation SLA workflows).
 * @module types/client-hub
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import type {
  AccountDomain,
  AllProfileRole,
  ClientWorkDeliveryStage,
  ClientWorkHealthStatus,
  ClientWorkMilestone,
} from '@/types/crm';

export type { AccountDomain };

export type HubPlatformRole = AllProfileRole;

export type WorkMemberRole =
  | 'manager'
  | 'employee'
  | 'freelancer'
  | 'client_primary'
  | 'client_stakeholder';

export type WorkMemberStatus = 'active' | 'expired' | 'revoked';

export type HubChannelType =
  | 'public_project'
  | 'team_internal'
  | 'super_admin_client_only'
  | 'direct_monitored';

export type HubDisciplineTag =
  | 'general'
  | 'design'
  | 'development'
  | 'qa'
  | 'strategy'
  | 'ops';

export type WorkTaskStatus =
  | 'todo'
  | 'in_progress'
  | 'in_review'
  | 'client_approval'
  | 'revision_requested'
  | 'client_approved'
  | 'completed';

export type HubMessageKind =
  | 'text'
  | 'voice_note'
  | 'drive_share'
  | 'system_event'
  | 'milestone_card';

export type HubReactionEmoji = '👍' | '✅' | '❤️' | '🔥' | '👀' | '🙌';

export type HubDriveResourceType =
  | 'file'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'folder';

export type HubVoiceMimeType =
  | 'audio/mp4'
  | 'audio/mp4;codecs=mp4a.40.2'
  | 'audio/webm'
  | 'audio/webm;codecs=opus'
  | 'audio/ogg'
  | 'audio/ogg;codecs=opus';

export type HubDlpClientMode = 'hard_redact' | 'flag_and_alert';

export type HubEscalationCategory =
  | 'delivery_delay'
  | 'quality_concern'
  | 'access_issue'
  | 'billing_dispute'
  | 'manager_complaint'
  | 'other';

export type HubEscalationStatus =
  | 'submitted'
  | 'acknowledged'
  | 'in_remediation'
  | 'pending_verification'
  | 'reopened'
  | 'super_admin_locked'
  | 'resolved';

export type HubEscalationTargetScope = 'manager_and_admin' | 'super_admin_only';

export type HubDlpIncidentType =
  | 'phone_number'
  | 'email_address'
  | 'whatsapp_link'
  | 'telegram_link'
  | 'external_booking_link'
  | 'obfuscated_contact';

export type HubDlpPatternType = 'email_address' | 'phone_number' | 'domain';

export type HubErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'HUB_DISABLED'
  | 'SEAT_EXPIRED_OR_REVOKED'
  | 'TEMP_PASSWORD_EXPIRED'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'RATE_LIMITED'
  | 'STORAGE_QUOTA_EXCEEDED'
  | 'INVALID_AUDIO_BINARY'
  | 'EDIT_WINDOW_EXPIRED'
  | 'DLP_LOCKED'
  | 'CONFLICT'
  | 'INTERNAL_ERROR';

export interface HubActionResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  code?: HubErrorCode;
  validationErrors?: Record<string, string>;
}

/**
 * Stripped trigger-synced project projection for external Client Hub and delivery surfaces.
 * Intentionally omits commercial contract values, CRM lead references, and internal agency notes.
 */
export interface HubProjectSafe {
  work_id: string;
  project_code: string;
  client_display_name: string;
  company: string | null;
  service_scope: string;
  delivery_stage: ClientWorkDeliveryStage;
  health_status: ClientWorkHealthStatus;
  client_progress_percent: number;
  hub_enabled: boolean;
  dlp_client_mode: HubDlpClientMode;
  hub_enabled_at: string | null;
  milestones: ClientWorkMilestone[];
  deliverables_url: string | null;
  kickoff_date: string;
  target_delivery_date: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * Returned by `SECURITY DEFINER public.hub_participant_directory(p_work_id)` with zero email or phone PII.
 */
export interface HubParticipantDirectoryEntry {
  user_id: string;
  public_display_alias: string;
  avatar_url: string | null;
  hub_badge_role: string;
  discipline_tag: HubDisciplineTag | null;
  can_direct_message_client: boolean;
}

export interface WorkMemberItem {
  id: string;
  work_id: string;
  user_id: string;
  member_role: WorkMemberRole;
  discipline_tag: HubDisciplineTag | null;
  public_display_alias: string;
  can_access_financials: boolean;
  can_direct_message_client: boolean;
  can_file_escalations: boolean;
  status: WorkMemberStatus;
  expires_at: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkTaskItem {
  id: string;
  work_id: string;
  milestone_id: string;
  assignee_id: string | null;
  assignee_alias: string | null;
  title: string;
  description: string | null;
  status: WorkTaskStatus;
  is_client_visible: boolean;
  client_summary: string | null;
  deliverable_drive_url: string | null;
  brand_assets_meta: Record<string, string>;
  revision_feedback: string | null;
  sort_order: number;
  due_date: string | null;
  client_approved_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface HubTaskInternalNoteItem {
  id: string;
  task_id: string;
  work_id: string;
  author_id: string | null;
  internal_note: string;
  created_at: string;
}

export interface HubChannelItem {
  id: string;
  work_id: string;
  slug: string;
  name: string;
  description: string | null;
  channel_type: HubChannelType;
  discipline_tag: HubDisciplineTag | null;
  dm_participant_a?: string | null;
  dm_participant_b?: string | null;
  is_archived: boolean;
  unread_count: number;
  last_message_at: string | null;
}

export interface HubVoiceNoteMetadata {
  id: string;
  storage_path: string;
  mime_type: HubVoiceMimeType;
  byte_size: number;
  duration_ms: number;
  waveform_peaks: ReadonlyArray<number>;
}

export interface HubDriveLinkMetadata {
  id: string;
  drive_file_id: string;
  resource_type: HubDriveResourceType;
  canonical_url: string;
  preview_embed_url: string;
  title: string;
  is_restricted_hint: boolean;
}

export interface HubReactionSummary {
  emoji: HubReactionEmoji;
  count: number;
  reacted_by_me: boolean;
  user_ids: string[];
}

export interface HubMessageItem {
  id: string;
  channel_id: string;
  work_id: string;
  sender_id: string | null;
  sender_display_snapshot: string;
  sender_role_snapshot:
    | 'admin'
    | 'manager'
    | 'employee'
    | 'freelancer'
    | 'client_primary'
    | 'client_stakeholder'
    | 'system';
  message_kind: HubMessageKind;
  body: string;
  parent_message_id: string | null;
  quoted_message_id: string | null;
  client_nonce: string;
  reply_count: number;
  last_reply_at: string | null;
  reply_participant_ids: string[];
  is_pinned: boolean;
  dlp_flagged: boolean;
  edited_at: string | null;
  created_at: string;
  reactions: HubReactionSummary[];
  voice_note: HubVoiceNoteMetadata | null;
  drive_links: HubDriveLinkMetadata[];
  is_optimistic?: boolean;
}

export interface HubEscalationItem {
  id: string;
  escalation_code: string;
  work_id: string;
  raised_by: string | null;
  category: HubEscalationCategory;
  severity: 'low' | 'medium' | 'high' | 'critical';
  target_scope: HubEscalationTargetScope;
  status: HubEscalationStatus;
  subject: string;
  description: string;
  channel_id: string | null;
  message_id: string | null;
  assigned_to: string | null;
  sla_due_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_summary: string | null;
  created_at: string;
  updated_at: string;
}

export interface HubRealtimeBroadcastEvent {
  type:
    | 'project_updated'
    | 'message_created'
    | 'message_updated'
    | 'message_deleted'
    | 'reaction_toggled'
    | 'channel_reclassified'
    | 'access_revoked'
    | 'escalation_updated'
    | 'dlp_alert';
  workId: string;
  channelId?: string;
  targetUserId?: string;
  payload?: unknown;
}
