/**
 * @file client-works-schemas.ts
 * @description Zod validation schemas and type inferences for post-conversion Client Works,
 *              project creation, detail editing, milestone CRUD, production stage state machines,
 *              archiving, and lead assignments.
 *              Separated from 'use server' modules to comply with Next.js Server Action boundary invariants.
 * @module lib/client-works-schemas
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { z } from 'zod';
import { isSafeHttpUrl } from '@/app/lib/client-hub-schemas';

export const clientWorkDeliveryStages = [
  'kickoff',
  'strategy',
  'design_ui_ux',
  'development',
  'review_qa',
  'delivered',
] as const;

export const clientWorkHealthStatuses = [
  'on_track',
  'at_risk',
  'blocked',
  'completed',
] as const;

const UUID_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Validates calendar dates strictly so impossible dates such as 2026-02-31 are rejected
 * instead of silently rolling over in Date constructors.
 */
const ISO_DATETIME_PREFIX_PATTERN =
  /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2}))?$/;

function isValidCalendarDate(val: string): boolean {
  const match = ISO_DATETIME_PREFIX_PATTERN.exec(val);
  if (!match) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = match[1].split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return false;
  }
  return !Number.isNaN(Date.parse(val));
}

/** Normalizes empty/whitespace-only strings to null so optional inputs from forms validate cleanly. */
function emptyToNull(value: unknown): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length === 0 ? null : trimmed;
  }
  return value;
}

const workIdSchema = z
  .string({ message: 'Client work ID is required.' })
  .regex(UUID_PATTERN, 'Client work ID must be a valid UUID.');

const nullableUuidSchema = z.preprocess(
  emptyToNull,
  z
    .string()
    .regex(UUID_PATTERN, 'Assigned user ID must be a valid UUID.')
    .nullable()
    .optional()
);

const optionalNullableString = (maxLen: number, label: string) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .max(maxLen, `${label} must not exceed ${maxLen} characters.`)
      .nullable()
      .optional()
  );

const optionalDateSchema = (label: string) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .refine(isValidCalendarDate, {
        message: `${label} must be a valid calendar date.`,
      })
      .nullable()
      .optional()
  );

const optionalHttpUrlSchema = (label: string) =>
  z.preprocess(
    emptyToNull,
    z
      .string()
      .max(500, `${label} must not exceed 500 characters.`)
      .refine((val) => isSafeHttpUrl(val), {
        message: `${label} must be a valid http:// or https:// URL without embedded credentials or control characters.`,
      })
      .nullable()
      .optional()
  );

export const clientWorkStageEnum = z.enum(clientWorkDeliveryStages, {
  message: 'Invalid delivery stage.',
});

export const clientWorkHealthEnum = z.enum(clientWorkHealthStatuses, {
  message: 'Invalid health status.',
});

export const clientWorkMilestoneStatusEnum = z.enum(
  ['pending', 'in_progress', 'completed'],
  {
    message: 'Milestone status must be pending, in_progress, or completed.',
  }
);

/**
 * Validation schema for individual milestone records stored in client_works.milestones JSONB.
 */
export const workMilestoneItemSchema = z.object({
  id: z
    .string({ message: 'Milestone identifier is required.' })
    .trim()
    .min(1, 'Milestone identifier is required.')
    .max(64, 'Milestone identifier must not exceed 64 characters.'),
  title: z
    .string({ message: 'Milestone title is required.' })
    .trim()
    .min(1, 'Milestone title is required.')
    .max(160, 'Milestone title must not exceed 160 characters.'),
  status: clientWorkMilestoneStatusEnum,
  completed_at: z.preprocess(
    emptyToNull,
    z
      .string()
      .max(64, 'Milestone completion timestamp must not exceed 64 characters.')
      .refine(isValidCalendarDate, {
        message: 'Milestone completion timestamp must be a valid ISO date or timestamp.',
      })
      .nullable()
      .optional()
  ),
  due_date: optionalDateSchema('Milestone due date'),
  assignee_id: nullableUuidSchema,
  deliverable_url: optionalHttpUrlSchema('Deliverable link'),
  is_client_visible: z.boolean().optional(),
  weight_percent: z
    .number({ message: 'Milestone weight must be numeric.' })
    .min(0, 'Milestone weight cannot be negative.')
    .max(100, 'Milestone weight cannot exceed 100.')
    .optional(),
});

export type WorkMilestoneItemFormData = z.infer<typeof workMilestoneItemSchema>;

/**
 * Validation schema for transitioning a client project across production delivery stages.
 */
export const updateClientWorkStageSchema = z.object({
  workId: workIdSchema,
  stage: clientWorkStageEnum,
  notes: optionalNullableString(1000, 'Stage transition note'),
});

export type UpdateClientWorkStageFormData = z.infer<
  typeof updateClientWorkStageSchema
>;

/**
 * Validation schema for updating operational delivery health status.
 */
export const updateClientWorkHealthSchema = z.object({
  workId: workIdSchema,
  healthStatus: clientWorkHealthEnum,
  reason: optionalNullableString(500, 'Health status explanation'),
});

export type UpdateClientWorkHealthFormData = z.infer<
  typeof updateClientWorkHealthSchema
>;

/**
 * Validation schema for toggling or updating a single milestone's status.
 */
export const updateClientWorkMilestoneSchema = z.object({
  workId: workIdSchema,
  milestoneId: z.string().trim().min(1, 'Milestone identifier is required.'),
  status: clientWorkMilestoneStatusEnum,
});

export type UpdateClientWorkMilestoneFormData = z.infer<
  typeof updateClientWorkMilestoneSchema
>;

/**
 * Validation schema for full milestone list CRUD (create, rename, reorder, assign, remove).
 */
export const upsertWorkMilestonesSchema = z.object({
  workId: workIdSchema,
  milestones: z
    .array(workMilestoneItemSchema)
    .max(40, 'Projects may contain at most 40 milestones.')
    .superRefine((milestones, ctx) => {
      const seen = new Set<string>();
      for (let i = 0; i < milestones.length; i += 1) {
        const id = milestones[i].id;
        if (seen.has(id)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [i, 'id'],
            message: `Duplicate milestone identifier "${id}" is not allowed.`,
          });
        }
        seen.add(id);
      }
    }),
});

export type UpsertWorkMilestonesFormData = z.infer<
  typeof upsertWorkMilestonesSchema
>;

/**
 * Validation schema for assigning Account, Creative, and Technical Leads to a client project.
 */
export const assignClientWorkLeadsSchema = z.object({
  workId: workIdSchema,
  accountLeadId: nullableUuidSchema,
  creativeLeadId: nullableUuidSchema,
  techLeadId: nullableUuidSchema,
});

export type AssignClientWorkLeadsFormData = z.infer<
  typeof assignClientWorkLeadsSchema
>;

/**
 * Enforces chronological consistency between kickoffDate and targetDeliveryDate when both are supplied.
 */
function validateKickoffDeliveryOrder(
  data: { kickoffDate?: string | null; targetDeliveryDate?: string | null },
  ctx: z.RefinementCtx
): void {
  if (!data.kickoffDate || !data.targetDeliveryDate) return;
  const kickoffMs = Date.parse(data.kickoffDate);
  const deliveryMs = Date.parse(data.targetDeliveryDate);
  if (Number.isFinite(kickoffMs) && Number.isFinite(deliveryMs) && deliveryMs < kickoffMs) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['targetDeliveryDate'],
      message: 'Target delivery date must be on or after the kickoff date.',
    });
  }
}

/**
 * Validation schema for creating a new Client Work project (direct or linked to an existing lead).
 */
export const createClientWorkSchema = z
  .object({
    clientName: z
      .string({ message: 'Client contact name is required.' })
      .trim()
      .min(2, 'Client name must be at least 2 characters.')
      .max(120, 'Client name must not exceed 120 characters.'),
    company: optionalNullableString(120, 'Company name'),
    leadId: nullableUuidSchema,
    serviceScope: z
      .string({ message: 'Service scope is required.' })
      .trim()
      .min(2, 'Service scope must be at least 2 characters.')
      .max(200, 'Service scope must not exceed 200 characters.'),
    contractValue: z.coerce
      .number({ message: 'Contract value must be a valid number.' })
      .min(0, 'Contract value cannot be negative.')
      .max(100_000_000_000, 'Contract value exceeds maximum limit.')
      .optional(),
    deliveryStage: clientWorkStageEnum.default('kickoff'),
    healthStatus: clientWorkHealthEnum.default('on_track'),
    accountLeadId: nullableUuidSchema,
    creativeLeadId: nullableUuidSchema,
    techLeadId: nullableUuidSchema,
    kickoffDate: optionalDateSchema('Kickoff date'),
    targetDeliveryDate: optionalDateSchema('Target delivery date'),
    deliverablesUrl: optionalHttpUrlSchema('Deliverables URL'),
    notes: optionalNullableString(4000, 'Project notes'),
    milestones: z
      .array(workMilestoneItemSchema)
      .max(40, 'Starter milestones cannot exceed 40 items.')
      .optional(),
  })
  .superRefine(validateKickoffDeliveryOrder);

export type CreateClientWorkFormData = z.infer<typeof createClientWorkSchema>;

/**
 * Validation schema for editing core project parameters.
 * `contractValue` is optional so non-financial staff can update scope, dates, and notes without altering revenue.
 */
export const updateClientWorkDetailsSchema = z
  .object({
    workId: workIdSchema,
    clientName: z
      .string({ message: 'Client contact name is required.' })
      .trim()
      .min(2, 'Client name must be at least 2 characters.')
      .max(120, 'Client name must not exceed 120 characters.'),
    company: optionalNullableString(120, 'Company name'),
    serviceScope: z
      .string({ message: 'Service scope is required.' })
      .trim()
      .min(2, 'Service scope must be at least 2 characters.')
      .max(200, 'Service scope must not exceed 200 characters.'),
    contractValue: z.coerce
      .number({ message: 'Contract value must be a valid number.' })
      .min(0, 'Contract value cannot be negative.')
      .max(100_000_000_000, 'Contract value exceeds maximum limit.')
      .optional(),
    kickoffDate: optionalDateSchema('Kickoff date'),
    targetDeliveryDate: optionalDateSchema('Target delivery date'),
    deliverablesUrl: optionalHttpUrlSchema('Deliverables URL'),
    notes: optionalNullableString(4000, 'Project notes'),
  })
  .superRefine(validateKickoffDeliveryOrder);

export type UpdateClientWorkDetailsFormData = z.infer<
  typeof updateClientWorkDetailsSchema
>;

/**
 * Validation schema for archiving or restoring a client project.
 */
export const archiveClientWorkSchema = z.object({
  workId: workIdSchema,
  archived: z.boolean(),
});

export type ArchiveClientWorkFormData = z.infer<typeof archiveClientWorkSchema>;

/**
 * Validation schema for permanently deleting a client project (admin-only).
 */
export const deleteClientWorkSchema = z.object({
  workId: workIdSchema,
});

export type DeleteClientWorkFormData = z.infer<typeof deleteClientWorkSchema>;
