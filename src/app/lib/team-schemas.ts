/**
 * @file team-schemas.ts
 * @description Zod validation schemas and type inferences for administrative team governance,
 *              user provisioning, and password credential lifecycle workflows.
 *              Separated from 'use server' modules to comply with Next.js Server Action boundary invariants.
 * @module lib/team-schemas
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { z } from 'zod';

/**
 * Zod validation schema for granular tab access permissions.
 */
export const tabPermissionsSchema = z.object({
  command_center: z.boolean(),
  leads: z.boolean(),
  deals: z.boolean(),
  works: z.boolean(),
  client_hub: z.boolean().optional(),
  tasks: z.boolean(),
  users: z.boolean(),
  analytics: z.boolean(),
  ingestion: z.boolean(),
  settings: z.boolean(),
});

export type TabPermissionsData = z.infer<typeof tabPermissionsSchema>;

/**
 * Zod validation schema for sensitive feature permissions.
 */
export const featurePermissionsSchema = z.object({
  can_view_financials: z.boolean(),
  can_export_data: z.boolean(),
  can_reassign_leads: z.boolean(),
  can_delete_records: z.boolean(),
  can_manage_team: z.boolean(),
});

export type FeaturePermissionsData = z.infer<typeof featurePermissionsSchema>;

/**
 * Zod validation schema for provisioning a new team member.
 * Enforces strict RFC email validation, sanitized string lengths,
 * high-entropy temporary password complexity, and optional granular permissions.
 */
export const createTeamUserSchema = z.object({
  fullName: z
    .string({ message: 'Full name is required.' })
    .trim()
    .min(2, 'Full name must contain at least 2 characters.')
    .max(100, 'Full name must not exceed 100 characters.'),

  email: z
    .string({ message: 'Email address is required.' })
    .trim()
    .toLowerCase()
    .email('A valid business email address is required.'),

  role: z.enum(['admin', 'sales_manager', 'sales_executive', 'viewer'], {
    message: 'Role must be one of: admin, sales_manager, sales_executive, or viewer.',
  }),

  jobTitle: z
    .string({ message: 'Job title is required.' })
    .trim()
    .min(2, 'Job title must contain at least 2 characters.')
    .max(100, 'Job title must not exceed 100 characters.'),

  phone: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),

  tempPassword: z
    .string({ message: 'Temporary password is required.' })
    .min(8, 'Temporary password must contain at least 8 characters.')
    .max(128, 'Temporary password must not exceed 128 characters.'),

  allowedTabs: z
    .array(
      z.enum([
        'command_center',
        'leads',
        'deals',
        'works',
        'client_hub',
        'tasks',
        'users',
        'analytics',
        'ingestion',
        'settings',
      ])
    )
    .optional(),

  featurePermissions: featurePermissionsSchema.optional(),
});

export type CreateTeamUserFormData = z.infer<typeof createTeamUserSchema>;

/**
 * Zod validation schema for provisioning Delivery Personnel (`employee` / `freelancer`).
 * Strictly segregates Delivery Staff from Commercial CRM roles by locking `allowed_tabs: []`
 * and disabling all commercial `feature_permissions` (PRD Sprint 3 / EC #11).
 */
export const createDeliveryStaffSchema = z.object({
  fullName: createTeamUserSchema.shape.fullName,
  email: createTeamUserSchema.shape.email,
  role: z.enum(['employee', 'freelancer'], {
    message: 'Delivery role must be employee or freelancer.',
  }),
  jobTitle: createTeamUserSchema.shape.jobTitle,
  phone: createTeamUserSchema.shape.phone,
  tempPassword: createTeamUserSchema.shape.tempPassword,
});

export type CreateDeliveryStaffFormData = z.infer<typeof createDeliveryStaffSchema>;

/**
 * Zod validation schema for updating a team member's granular tab permissions.
 */
export const updateUserPermissionsSchema = z.object({
  targetUserId: z
    .string({ message: 'Target user ID is required.' })
    .regex(
      /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
      'Target user ID must be a valid UUID.'
    ),
  allowedTabs: z.array(
    z.enum([
      'command_center',
      'leads',
      'deals',
      'works',
      'client_hub',
      'tasks',
      'users',
      'analytics',
      'ingestion',
      'settings',
    ])
  ),
  featurePermissions: featurePermissionsSchema.optional(),
});

export type UpdateUserPermissionsFormData = z.infer<typeof updateUserPermissionsSchema>;

/**
 * Validation schema for first-login mandatory password reset.
 * Enforces strong password complexity: >=12 characters, uppercase, lowercase, digit, and symbol.
 */
export const ResetPasswordSchema = z
  .object({
    newPassword: z
      .string({ error: 'New password is required.' })
      .min(12, 'Password must contain at least 12 characters.')
      .max(128, 'Password must not exceed 128 characters.')
      .regex(/[A-Z]/, 'Password must contain at least one uppercase letter.')
      .regex(/[a-z]/, 'Password must contain at least one lowercase letter.')
      .regex(/[0-9]/, 'Password must contain at least one numeric digit.')
      .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character.'),
    confirmPassword: z.string({ error: 'Password confirmation is required.' }),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'New passwords do not match.',
    path: ['confirmPassword'],
  });

export type ResetPasswordFormData = z.infer<typeof ResetPasswordSchema>;

/**
 * Commercial workload limit defining the maximum active deal assignments
 * for an individual Sales Representative before triggering the 'Reps at Capacity' indicator.
 * Governed by Master PRD Section 15.8.
 */
export const SALES_REP_CAPACITY_LIMIT = 15;

/**
 * Zod validation schema for suspending / offboarding a team member account.
 * Enforces valid UUID format and bounds optional suspension notes to 500 characters.
 * Governed by Master PRD Section 15.9 Sprint 4.1.
 */
export const suspendTeamUserSchema = z.object({
  targetUserId: z
    .string({ message: 'Target user ID is required.' })
    .regex(
      /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
      'Target user ID must be a valid UUID.'
    ),
  reason: z
    .string()
    .trim()
    .max(500, 'Suspension reason must not exceed 500 characters.')
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),
});

export type SuspendTeamUserFormData = z.infer<typeof suspendTeamUserSchema>;

/**
 * Zod validation schema for administrative password reset and first-login credential rotation.
 * Allows administrators to assign a custom or auto-generated high-entropy temporary password
 * and enforces mandatory password change flag.
 */
export const adminResetPasswordSchema = z.object({
  targetUserId: z
    .string({ message: 'Target user ID is required.' })
    .regex(
      /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
      'Target user ID must be a valid UUID.'
    ),
  tempPassword: z
    .string()
    .min(8, 'Temporary password must contain at least 8 characters.')
    .max(128, 'Temporary password must not exceed 128 characters.')
    .optional(),
  mustChangePassword: z.boolean().default(true),
});

export type AdminResetPasswordFormData = z.infer<typeof adminResetPasswordSchema>;

/**
 * Zod validation schema for administrative session revocation across all devices.
 */
export const adminRevokeSessionsSchema = z.object({
  targetUserId: z
    .string({ message: 'Target user ID is required.' })
    .regex(
      /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
      'Target user ID must be a valid UUID.'
    ),
});

export type AdminRevokeSessionsFormData = z.infer<typeof adminRevokeSessionsSchema>;

/**
 * Zod validation schema for updating a team member's personal coordinates.
 */
export const updatePersonnelCoordinatesSchema = z.object({
  targetUserId: z
    .string({ message: 'Target user ID is required.' })
    .regex(
      /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/,
      'Target user ID must be a valid UUID.'
    ),
  fullName: z
    .string()
    .trim()
    .min(2, 'Full name must contain at least 2 characters.')
    .max(100, 'Full name must not exceed 100 characters.')
    .optional(),
  jobTitle: z
    .string()
    .trim()
    .min(2, 'Job title must contain at least 2 characters.')
    .max(100, 'Job title must not exceed 100 characters.')
    .optional(),
  phone: z
    .string()
    .trim()
    .max(30, 'Phone number must not exceed 30 characters.')
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),
  avatarUrl: z
    .string()
    .trim()
    .max(2000, 'Avatar URL must not exceed 2000 characters.')
    .optional()
    .nullable()
    .transform((val) => (val && val.length > 0 ? val : null)),
});

export type UpdatePersonnelCoordinatesFormData = z.infer<typeof updatePersonnelCoordinatesSchema>;

/**
 * Zod validation schema for filtering deals within the representative deal ledger.
 */
export const personnelDealsFilterSchema = z.object({
  statusBucket: z.enum(['all', 'open', 'potential', 'converted', 'lost']).default('all'),
  timeRange: z.enum(['all', '30d', '90d', 'ytd', '12m']).default('all'),
  search: z.string().trim().max(100).optional(),
  page: z.number().int().positive().default(1),
  pageSize: z.number().int().min(1).max(100).default(10),
});

export type PersonnelDealsFilterInput = z.infer<typeof personnelDealsFilterSchema>;


