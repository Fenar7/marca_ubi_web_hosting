"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/app/lib/supabase/server";
import { dashboardFeature } from "@/app/admin/lib/dashboardContracts";
import { isCrmReadRole, isCrmWriteRole } from "@/app/lib/team-permissions-config";
import { ROLE_DEFAULT_TABS } from "@/types/crm";
import {
  addInquirySchema,
  bulkTriageInquiriesSchema,
  bulkTriageResultSchema,
  inquiryCaptureResultSchema,
  inquiryContactSchema,
  inquiryLeadMatchesSchema,
  inquiryTriageResultSchema,
  linkInquirySchema,
  logInquiryTouchpointSchema,
  promoteInquirySchema,
  touchpointResultSchema,
  unlinkInquiryResultSchema,
  unlinkInquirySchema,
  updateInquirySchema,
} from "@/app/lib/inquiry-schemas";
import type { z } from "zod";

type Failure = { success: false; error: string };
type Result<T> = Failure | { success: true; data: T };
type LeadMatch = {
  id: string;
  lead_ref: string;
  name: string;
  company: string | null;
};

const failure = (error: string): Failure => ({ success: false, error });

/**
 * Verifies caller authentication, active profile status, `ingestion` tab authorization,
 * and role-scoped write capabilities. Database RLS and SECURITY DEFINER RPCs independently
 * enforce row-ownership and financial bounds at the Postgres boundary.
 */
async function inquiryOperator() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) return null;

  const { data: profile, error } = await supabase
    .from("profiles")
    .select("role,status,allowed_tabs,feature_permissions")
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    console.error("[inquiry] Operator lookup failed", { code: error.code });
    return null;
  }
  if (!profile || profile.status !== "active" || !isCrmReadRole(profile.role)) {
    return null;
  }

  const role = profile.role;
  const tabs: unknown = profile.allowed_tabs;
  const hasTab = (tab: "ingestion" | "leads") =>
    role === "admin" ||
    (Array.isArray(tabs) && tabs.length > 0
      ? tabs.includes(tab)
      : Boolean(ROLE_DEFAULT_TABS[role]?.[tab]));

  if (!hasTab("ingestion")) return null;
  if (!isCrmWriteRole(role)) {
    return null;
  }

  const canManageAll = role === "admin" || role === "sales_manager";
  const canUpdateAssigned = canManageAll || role === "sales_executive";
  const canResolve = hasTab("leads") && canUpdateAssigned;
  const canViewFinancials = dashboardFeature(
    role,
    profile.feature_permissions,
    "can_view_financials",
  );

  return {
    supabase,
    userId: user.id,
    role,
    canManageAll,
    canUpdateAssigned,
    canResolve,
    canViewFinancials,
  };
}

/**
 * Maps PostgreSQL / PostgREST error codes to clear, non-leaking operator feedback.
 * Distinguishes idempotency replay conflicts from duplicate-lead email collisions (`23505`).
 */
function writeFailure(
  operation: string,
  error: { code?: string; message?: string } | null,
): Failure {
  console.error("[inquiry] Write did not complete", {
    operation,
    code: error?.code ?? "invalid_response",
  });
  switch (error?.code) {
    case "40001":
      return failure("This inquiry has changed. Reload it and try again.");
    case "42501":
      return failure("You do not have permission to make this change.");
    case "23505": {
      const msg = error.message?.toLowerCase() ?? "";
      if (msg.includes("retry conflicts")) {
        return failure(
          "This submission conflicts with a previous entry. Review the inbox before trying again.",
        );
      }
      return failure(
        "A lead with this email already exists. Link to that existing lead instead.",
      );
    }
    case "22023":
      return failure(
        "One or more values are no longer valid. Check the selected lead, owner, and status.",
      );
    default:
      return failure("The inquiry could not be saved. Please try again.");
  }
}

/** Revalidates related CRM workspaces only after the database commits the transaction. */
function refreshInquiryViews(leadChanged = false, inquiryId?: string): void {
  revalidatePath("/admin/ingestion");
  if (inquiryId) {
    revalidatePath(`/admin/ingestion/${inquiryId}`);
  }
  if (leadChanged) {
    revalidatePath("/admin");
    revalidatePath("/admin/leads");
    revalidatePath("/admin/deals");
    revalidatePath("/admin/tasks");
    revalidatePath("/admin/analytics");
  }
}

/** Matches exact normalized email/phone/corporate-domain coordinates against existing CRM leads. */
export async function findInquiryMatchesAction(
  input: unknown,
): Promise<Result<LeadMatch[]>> {
  const operator = await inquiryOperator();
  if (!operator?.canResolve) {
    return failure("You do not have permission to look up leads.");
  }
  const parsed = inquiryContactSchema.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0].message);
  const { email, phone } = parsed.data;
  const { data, error } = await operator.supabase.rpc("find_inquiry_matches", {
    p_email: email,
    p_phone: phone,
  });
  const matches = inquiryLeadMatchesSchema.safeParse(data);
  if (error || !matches.success) {
    console.error("[inquiry] Match lookup failed", { code: error?.code });
    return failure(
      "Lead matches could not be loaded. Try again or save for review.",
    );
  }
  return { success: true, data: matches.data };
}

/** Captures a manual inquiry with server-owned provenance and idempotency protection. */
export async function addInquiryAction(
  input: unknown,
): Promise<Result<z.infer<typeof inquiryCaptureResultSchema>>> {
  const operator = await inquiryOperator();
  if (!operator?.canManageAll) {
    return failure("You do not have permission to add inquiries.");
  }
  const parsed = addInquirySchema.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0].message);
  const entry = parsed.data;
  if (entry.linkMode !== "review" && !operator.canResolve) {
    return failure("You do not have permission to link or create leads.");
  }
  if (entry.receivedAt && Date.parse(entry.receivedAt) > Date.now() + 60_000) {
    return failure("Received time cannot be in the future.");
  }

  const safeExpectedValue = operator.canViewFinancials
    ? (entry.expectedValue ?? null)
    : null;

  const { data, error } = await operator.supabase.rpc("record_inquiry", {
    p_input: {
      origin: "manual",
      idempotency_key: entry.idempotencyKey,
      name: entry.name,
      email: entry.email,
      phone: entry.phone,
      company: entry.company,
      service_category: entry.serviceCategory,
      preferred_channel: entry.preferredChannel ?? null,
      expected_value: safeExpectedValue,
      priority: entry.priority ?? null,
      summary: entry.summary,
      original_channel: entry.originalChannel,
      received_at: entry.receivedAt,
      assigned_to: entry.ownerId,
      linked_lead_id: entry.leadId,
      link_mode: entry.linkMode,
    },
  });
  const committed = inquiryCaptureResultSchema.safeParse(data);
  if (error || !committed.success) return writeFailure("capture", error);
  refreshInquiryViews(Boolean(committed.data.lead_id), committed.data.id);
  return { success: true, data: committed.data };
}

/** Links an open inquiry to an existing lead or creates a default lead record atomically. */
export async function linkInquiryAction(
  input: unknown,
): Promise<Result<z.infer<typeof inquiryCaptureResultSchema>>> {
  const operator = await inquiryOperator();
  if (!operator?.canResolve) {
    return failure("You do not have permission to link inquiries.");
  }
  const parsed = linkInquirySchema.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0].message);
  const change = parsed.data;
  const { data, error } = await operator.supabase.rpc("link_inquiry", {
    p_inquiry_id: change.inquiryId,
    p_expected_updated_at: change.expectedUpdatedAt,
    p_link_mode: change.linkMode,
    p_lead_id: change.leadId ?? null,
  });
  const committed = inquiryCaptureResultSchema.safeParse(data);
  if (error || !committed.success) return writeFailure("link", error);
  refreshInquiryViews(Boolean(committed.data.lead_id), change.inquiryId);
  return { success: true, data: committed.data };
}

/** Updates inquiry state and owner with optimistic concurrency locking and SLA stamping. */
export async function updateInquiryAction(
  input: unknown,
): Promise<Result<z.infer<typeof inquiryTriageResultSchema>>> {
  const operator = await inquiryOperator();
  if (!operator?.canUpdateAssigned) {
    return failure("You do not have permission to update inquiries.");
  }
  const parsed = updateInquirySchema.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0].message);
  const change = parsed.data;
  const { data, error } = await operator.supabase.rpc("triage_inquiry", {
    p_inquiry_id: change.inquiryId,
    p_expected_updated_at: change.expectedUpdatedAt,
    p_state: change.state,
    p_owner_id: change.ownerId,
    p_close_reason: change.state === "closed" ? change.closeReason : null,
  });
  const committed = inquiryTriageResultSchema.safeParse(data);
  if (error || !committed.success) return writeFailure("triage", error);
  refreshInquiryViews(true, change.inquiryId);
  return { success: true, data: committed.data };
}

/**
 * Promotes an unlinked live inquiry directly into a commercial Lead / Deal with
 * target stage, deal valuation, priority, owner, and follow-up schedule.
 */
export async function promoteInquiryAction(
  input: unknown,
): Promise<Result<z.infer<typeof inquiryCaptureResultSchema>>> {
  const operator = await inquiryOperator();
  if (!operator?.canResolve) {
    return failure("You do not have permission to promote inquiries to leads.");
  }
  const parsed = promoteInquirySchema.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0].message);
  const entry = parsed.data;
  const safeValue = operator.canViewFinancials ? entry.expectedValue : 0;

  const { data, error } = await operator.supabase.rpc(
    "promote_inquiry_to_lead",
    {
      p_inquiry_id: entry.inquiryId,
      p_expected_updated_at: entry.expectedUpdatedAt,
      p_stage_name: entry.stageName,
      p_expected_value: safeValue,
      p_priority: entry.priority,
      p_assigned_to: entry.assignedTo,
      p_next_follow_up: entry.nextFollowUp,
      p_company_website: entry.companyWebsite,
      p_industry: entry.industry,
      p_budget_bracket: entry.budgetBracket,
      p_notes: entry.notes,
    },
  );
  const committed = inquiryCaptureResultSchema.safeParse(data);
  if (error || !committed.success) return writeFailure("promote", error);
  refreshInquiryViews(true, entry.inquiryId);
  return { success: true, data: committed.data };
}

/** Executes bulk triage actions (assign, mark reviewed, close, archive test) atomically. */
export async function bulkTriageInquiriesAction(
  input: unknown,
): Promise<Result<z.infer<typeof bulkTriageResultSchema>>> {
  const operator = await inquiryOperator();
  if (!operator?.canManageAll) {
    return failure("You do not have permission to run bulk inquiry triage.");
  }
  const parsed = bulkTriageInquiriesSchema.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0].message);
  const payload = parsed.data;

  const { data, error } = await operator.supabase.rpc(
    "bulk_triage_inquiries",
    {
      p_inquiry_ids: payload.inquiryIds,
      p_action: payload.action,
      p_assigned_to: payload.action === "assign" ? payload.assignedTo : null,
      p_close_reason: payload.action === "close" ? payload.closeReason : null,
    },
  );
  const committed = bulkTriageResultSchema.safeParse(data);
  if (error || !committed.success) return writeFailure("bulk_triage", error);
  refreshInquiryViews(false);
  return { success: true, data: committed.data };
}

/** Unlinks an inquiry from an erroneous lead association and resets outcome to needs_review. */
export async function unlinkInquiryLeadAction(
  input: unknown,
): Promise<Result<z.infer<typeof unlinkInquiryResultSchema>>> {
  const operator = await inquiryOperator();
  if (!operator?.canResolve) {
    return failure("You do not have permission to unlink leads.");
  }
  const parsed = unlinkInquirySchema.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0].message);
  const change = parsed.data;

  const { data, error } = await operator.supabase.rpc("unlink_inquiry_lead", {
    p_inquiry_id: change.inquiryId,
    p_expected_updated_at: change.expectedUpdatedAt,
  });
  const committed = unlinkInquiryResultSchema.safeParse(data);
  if (error || !committed.success) return writeFailure("unlink", error);
  refreshInquiryViews(true, change.inquiryId);
  return { success: true, data: committed.data };
}

/**
 * Logs an outreach touchpoint on an inquiry, stamps SLA `first_responded_at`,
 * and mirrors the activity into `lead_activities` when linked.
 */
export async function logInquiryTouchpointAction(
  input: unknown,
): Promise<Result<z.infer<typeof touchpointResultSchema>>> {
  const operator = await inquiryOperator();
  if (!operator?.canUpdateAssigned) {
    return failure("You do not have permission to log touchpoints.");
  }
  const parsed = logInquiryTouchpointSchema.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0].message);
  const entry = parsed.data;

  const { data, error } = await operator.supabase.rpc(
    "log_inquiry_touchpoint",
    {
      p_inquiry_id: entry.inquiryId,
      p_channel: entry.channel,
      p_summary: entry.summary,
    },
  );
  const committed = touchpointResultSchema.safeParse(data);
  if (error || !committed.success) return writeFailure("touchpoint", error);
  refreshInquiryViews(true, entry.inquiryId);
  return { success: true, data: committed.data };
}
