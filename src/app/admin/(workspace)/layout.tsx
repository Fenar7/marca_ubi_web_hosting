/**
 * @file layout.tsx
 * @description Master CRM Workspace Shell Layout for all authenticated /admin routes.
 *              Verifies active Supabase session and user role, injects layout CSS variables,
 *              and provides persistent sidebar, header, and mobile navigation drawers.
 * @module app/admin/(workspace)/layout
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import React from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCachedCallerProfile } from "@/app/lib/supabase/server";
import {
  isClientRole,
  isCrmReadRole,
  isDeliveryStaffRole,
} from "@/app/lib/team-permissions-config";
import type { CrmUserRole } from "@/types/crm";
import { AdminWorkspaceShell } from "@/app/admin/components/layout/AdminWorkspaceShell";
import { isTabAuthorized } from "@/app/admin/components/layout/navigationConfig";
import { getUtcDayWindow } from "@/app/admin/lib/followUpQueue";
import { getAdminHubNotificationsSummaryAction } from "@/app/actions/admin-notifications";
import overviewStyles from "@/app/admin/components/Dashboard/OverviewWorkspace.module.scss";

/**
 * Guarantees dynamic request-time rendering and zero stale cache across all authenticated CRM routes.
 * Prevents build-time prerendering workers from attempting unauthenticated database queries.
 */
export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: {
    template: "%s | Marca Ubi Enterprise CRM",
    default: "Command Center | Marca Ubi Enterprise CRM",
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminWorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}): Promise<React.ReactElement> {
  const { supabase, user, profile, error: profileError } = await getCachedCallerProfile();

  if (!user) {
    redirect("/admin/login?next=%2Fadmin");
  }

  // Access is based on the current database profile, not potentially stale token metadata.
  if (profileError || !profile) {
    console.error("[workspace] Caller profile unavailable", {
      reason: profileError ? "query_failed" : "missing_profile",
      code: profileError?.code,
    });
    return (
      <main className={overviewStyles.overview} role="alert">
        <div className={overviewStyles.quietState}>
          <h1>Workspace temporarily unavailable</h1>
          <p>We couldn&apos;t verify your account. Please try again.</p>
          <form action="/admin" method="get">
            <button className={overviewStyles.secondaryButton} type="submit">Try again</button>
          </form>
        </div>
      </main>
    );
  }

  if (profile.status !== "active") {
    redirect("/admin/login?error=account_suspended");
  }

  const resolvedRawRole: string | undefined = profile.role;
  const resolvedDomain: string | undefined = profile.account_domain;

  if (resolvedDomain === "client_hub" || isClientRole(resolvedRawRole)) {
    redirect("/hub");
  }

  if (isDeliveryStaffRole(resolvedRawRole)) {
    redirect("/admin/my-desk");
  }

  if (!isCrmReadRole(resolvedRawRole)) {
    redirect("/admin/login?error=unauthorized_role_access");
  }

  const userRole: CrmUserRole = resolvedRawRole;

  const userDisplay = {
    id: user.id,
    name: profile?.full_name || user.email?.split("@")[0] || "Team Member",
    email: user.email || "",
    role: userRole,
    jobTitle: profile?.job_title || "Commercial Personnel",
    avatarUrl: profile?.avatar_url || null,
    allowed_tabs: (profile?.allowed_tabs as string[]) || undefined,
    feature_permissions: profile?.feature_permissions || undefined,
  };

  // Match visible overdue + today queues in parallel with Client Hub notification summary.
  const dueTasksPromise = (async (): Promise<number | undefined> => {
    try {
      if (isTabAuthorized("tasks", userDisplay)) {
        const { end, date } = getUtcDayWindow(new Date());
        const tasksQuery = supabase
          .from("leads")
          .select("id, funnel_statuses!inner(bucket)", {
            count: "exact",
            head: true,
          })
          .not("next_follow_up", "is", null)
          .lte("next_follow_up", end)
          .in("funnel_statuses.bucket", ["open", "potential"])
          .or(
            `and(or(revisit_date.is.null,revisit_date.lte.${date}),or(brief_payload->synthetic_benchmark.is.null,brief_payload->>synthetic_benchmark.neq.true))`,
          );
        const { count, error } = await tasksQuery;
        if (error) {
          console.error("[workspace] Due follow-up count unavailable", {
            code: error.code,
          });
          return undefined;
        }
        return count !== null ? count : undefined;
      }
    } catch (cause: unknown) {
      console.error(
        "[workspace] Due follow-up count request failed",
        cause instanceof Error ? cause.name : "UnknownError",
      );
    }
    return undefined;
  })();

  const hubSummaryPromise = getAdminHubNotificationsSummaryAction().catch(
    (cause: unknown) => {
      console.error(
        "[workspace] Hub notification summary unavailable",
        cause instanceof Error ? cause.name : "UnknownError",
      );
      return undefined;
    },
  );

  const [dueTasksCount, hubSummary] = await Promise.all([
    dueTasksPromise,
    hubSummaryPromise,
  ]);
  const hubNotificationsCount = hubSummary?.total;

  return (
    <AdminWorkspaceShell
      currentUser={userDisplay}
      dueTasksCount={dueTasksCount}
      hubNotificationsCount={hubNotificationsCount}
    >
      {children}
    </AdminWorkspaceShell>
  );
}
