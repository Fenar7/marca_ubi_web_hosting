import { z } from "zod";
import { SERVICE_CATEGORIES } from "./lead-schemas";
import { normalizeEmail, normalizePhone } from "./normalization";

/**
 * Strips NUL bytes and ASCII control characters without HTML-entity encoding.
 * React escapes text nodes on render; pre-encoding before Postgres corrupts `&`, `'`, and `"`.
 */
function stripControlChars(value: string, preserveNewlines = false): string {
  const pattern = preserveNewlines
    ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
    : /[\u0000-\u001F\u007F]/g;
  return value.replace(pattern, preserveNewlines ? "" : " ").trim();
}

const optionalText = (max: number, preserveNewlines = false) =>
  z
    .string()
    .transform((value) => stripControlChars(value.replaceAll("\0", ""), preserveNewlines))
    .pipe(z.string().max(max))
    .nullish()
    .transform((value) => value || null);

const plainText = (max: number, preserveNewlines = false) =>
  z
    .string()
    .nullish()
    .transform((value) => {
      if (!value) return null;
      const cleaned = stripControlChars(value.replaceAll("\0", ""), preserveNewlines);
      return cleaned || null;
    })
    .pipe(z.string().max(max).nullable());

const requiredText = (max: number, message: string, preserveNewlines = false) =>
  z
    .string()
    .transform((value) => stripControlChars(value.replaceAll("\0", ""), preserveNewlines))
    .pipe(z.string().min(1, message).max(max));

/** Enforces an explicit HTTP/HTTPS scheme so `javascript:`, `data:`, and schemaless strings are rejected. */
function isSafeHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const optionalSafeUrl = (max: number) =>
  plainText(max).refine(
    (value) => !value || isSafeHttpUrl(value),
    "Enter a valid website URL.",
  );

const email = optionalText(255)
  .transform(normalizeEmail)
  .pipe(z.email("Enter a valid email address.").nullable());

const phone = optionalText(50).transform((value, context) => {
  const result = normalizePhone(value);
  if (
    value &&
    (!result.phone || result.warning || !/^\+\d{7,15}$/.test(result.phone))
  ) {
    context.addIssue({
      code: "custom",
      message: "Enter a valid phone number, including its country code.",
    });
    return z.NEVER;
  }
  return result.phone;
});

const uuid = z.uuid();
const state = z.enum(["new", "reviewed", "closed"]);
const datetime = z.iso.datetime({ offset: true });

export const INQUIRY_PREFERRED_CHANNELS = ["Email", "Phone", "WhatsApp", "Meeting", "Any"] as const;
export const INQUIRY_PRIORITIES = ["Low", "Medium", "High", "Critical"] as const;
export const INQUIRY_TOUCHPOINT_CHANNELS = ["call", "email", "whatsapp", "meeting", "note"] as const;
export const INQUIRY_BULK_ACTIONS = ["mark_reviewed", "assign", "close", "archive_test"] as const;
export const INQUIRY_ACTIVITY_EVENT_TYPES = [
  "received",
  "linked",
  "triaged",
  "backfilled",
  "assigned",
  "unlinked",
  "promoted",
  "bulk_triaged",
  "touchpoint_logged",
] as const;

export const inquiryActivityEventTypeSchema = z.enum(INQUIRY_ACTIVITY_EVENT_TYPES);

/** A staff entry carries no caller-supplied origin or mutation authority. */
export const addInquirySchema = z
  .strictObject({
    idempotencyKey: uuid,
    name: requiredText(100, "Enter a contact name."),
    email,
    phone,
    company: plainText(120),
    serviceCategory: z.preprocess(
      (value) => (value === "" ? null : value),
      z.enum(SERVICE_CATEGORIES).nullish(),
    ),
    preferredChannel: z.preprocess(
      (value) => (value === "" ? null : value),
      z.enum(INQUIRY_PREFERRED_CHANNELS).nullish(),
    ),
    expectedValue: z.preprocess(
      (value) => (value === "" || value === null || value === undefined ? null : Number(value)),
      z
        .number({ message: "Expected value must be numeric." })
        .finite()
        .min(0, "Expected value cannot be negative.")
        .max(9_999_999_999.99, "Expected value exceeds maximum allowed limit.")
        .nullish(),
    ),
    priority: z.preprocess(
      (value) => (value === "" ? null : value),
      z.enum(INQUIRY_PRIORITIES).nullish(),
    ),
    summary: requiredText(4000, "Enter an inquiry summary.", true),
    originalChannel: z.enum([
      "email",
      "phone",
      "referral",
      "in_person",
      "other",
    ]),
    receivedAt: datetime.nullish(),
    ownerId: uuid.nullish(),
    leadId: uuid.nullish(),
    linkMode: z.enum(["review", "link", "create"]),
  })
  .superRefine((value, context) => {
    if (!value.email && !value.phone) {
      context.addIssue({
        code: "custom",
        path: ["email"],
        message: "Enter an email address or phone number.",
      });
    }
    if ((value.linkMode === "link") !== Boolean(value.leadId)) {
      context.addIssue({
        code: "custom",
        path: ["leadId"],
        message: "Select an existing lead when choosing to link.",
      });
    }
  });

export const inquiryContactSchema = z
  .strictObject({ email, phone })
  .refine(
    (value) => Boolean(value.email || value.phone),
    "Enter an email address or phone number.",
  );

/** A revision timestamp prevents stale edits from overwriting another operator's decision. */
export const updateInquirySchema = z
  .strictObject({
    inquiryId: uuid,
    expectedUpdatedAt: datetime,
    state,
    ownerId: uuid.nullable(),
    closeReason: plainText(500),
  })
  .refine((value) => value.state !== "closed" || Boolean(value.closeReason), {
    path: ["closeReason"],
    message: "Enter a reason for closing this inquiry.",
  });

export const linkInquirySchema = z
  .strictObject({
    inquiryId: uuid,
    expectedUpdatedAt: datetime,
    linkMode: z.enum(["link", "create"]),
    leadId: uuid.nullish(),
  })
  .refine((value) => (value.linkMode === "link") === Boolean(value.leadId), {
    path: ["leadId"],
    message: "Select an existing lead when choosing to link.",
  });

/** Validates direct inquiry-to-lead qualification & pipeline placement. */
export const promoteInquirySchema = z.strictObject({
  inquiryId: uuid,
  expectedUpdatedAt: datetime,
  stageName: z.preprocess(
    (value) => (typeof value === "string" ? stripControlChars(value.replaceAll("\0", "")) || "New" : "New"),
    z.string().min(1).max(80),
  ),
  expectedValue: z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? 0 : Number(value)),
    z
      .number({ message: "Expected value must be numeric." })
      .finite()
      .min(0, "Expected value cannot be negative.")
      .max(9_999_999_999.99, "Expected value exceeds maximum allowed limit."),
  ),
  priority: z.preprocess(
    (value) => (value === "" || value === null || value === undefined ? "Medium" : value),
    z.enum(INQUIRY_PRIORITIES),
  ),
  assignedTo: z.preprocess(
    (value) => (value === "" ? null : value),
    uuid.nullish().transform((value) => value ?? null),
  ),
  nextFollowUp: z.preprocess(
    (value) => (value === "" ? null : value),
    datetime.nullish().transform((value) => value ?? null),
  ),
  companyWebsite: optionalSafeUrl(255),
  industry: plainText(100),
  budgetBracket: plainText(100),
  notes: plainText(4000, true),
});

export const bulkTriageInquiriesSchema = z
  .strictObject({
    inquiryIds: z.array(uuid).min(1, "Select at least one inquiry.").max(100),
    action: z.enum(INQUIRY_BULK_ACTIONS),
    assignedTo: z.preprocess(
      (value) => (value === "" ? null : value),
      uuid.nullish().transform((value) => value ?? null),
    ),
    closeReason: plainText(500),
  })
  .superRefine((value, context) => {
    if (value.action === "assign" && !value.assignedTo) {
      context.addIssue({
        code: "custom",
        path: ["assignedTo"],
        message: "Select an owner to assign the selected inquiries.",
      });
    }
    if (value.action === "close" && !value.closeReason) {
      context.addIssue({
        code: "custom",
        path: ["closeReason"],
        message: "Enter a reason for closing the selected inquiries.",
      });
    }
  });

export const unlinkInquirySchema = z.strictObject({
  inquiryId: uuid,
  expectedUpdatedAt: datetime,
});

export const logInquiryTouchpointSchema = z.strictObject({
  inquiryId: uuid,
  channel: z.enum(INQUIRY_TOUCHPOINT_CHANNELS),
  summary: requiredText(2000, "Enter touchpoint notes.", true),
});

export const inquiryCaptureResultSchema = z.object({
  id: uuid,
  inquiry_ref: z.string().min(1),
  lead_id: uuid.nullish(),
  lead_ref: z.string().nullish(),
  outcome: z.enum(["created", "linked", "needs_review"]),
  replayed: z.boolean(),
});

export const inquiryLeadMatchesSchema = z
  .array(
    z.object({
      id: uuid,
      lead_ref: z.string(),
      name: z.string(),
      company: z.string().nullable(),
    }),
  )
  .max(20);

export const inquiryTriageResultSchema = z.object({
  id: uuid,
  state,
  updated_at: datetime,
  assigned_to: uuid.nullable().optional(),
  close_reason: z.string().nullable().optional(),
});

export const duplicateSummaryItemSchema = z.object({
  inquiry_id: uuid,
  matching_lead_count: z.number().int().nonnegative(),
  matching_peer_inquiry_count: z.number().int().nonnegative(),
});

export const duplicateSummarySchema = z.array(duplicateSummaryItemSchema);

export const bulkTriageResultSchema = z.object({
  updated_count: z.number().int().nonnegative(),
  action: z.enum(INQUIRY_BULK_ACTIONS),
});

export const unlinkInquiryResultSchema = z.object({
  id: uuid,
  updated_at: datetime,
});

export const touchpointResultSchema = z.object({
  id: uuid,
  first_responded_at: datetime.nullable(),
  updated_at: datetime,
});
