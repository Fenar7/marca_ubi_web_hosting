/**
 * @file phase-2-navigation-and-routes.test.ts
 * @description Unit test suite for Phase 2: Dynamic Tab Navigation Rail, Role Sandboxing & Route Restructure.
 * @author Fenar7 <86710532+Fenar7@users.noreply.github.com>
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  NAVIGATION_GROUPS,
  isTabAuthorized,
  getNavigationSearchResults,
} from "../../src/app/admin/components/layout/navigationConfig";
import { CRM_TAB_REGISTRY, type CurrentUserSession } from "../../src/types/crm";

describe("Phase 2: Navigation Taxonomy, RBAC Evaluation & Route Architecture", () => {
  it("limits launcher results and record search routes to permitted tabs", () => {
    // Granular allowed_tabs narrow the desk to Deals, but the Client Hub rides
    // on a hard role grant (admin/sales_manager) mirroring its route guard, so
    // it must surface here while every other destination stays filtered out.
    const restricted: CurrentUserSession = {
      id: "restricted",
      email: "restricted@example.test",
      name: "Restricted",
      role: "sales_manager",
      allowed_tabs: ["deals"],
    };
    assert.deepStrictEqual(
      getNavigationSearchResults("", restricted).map((item) => item.href),
      ["/admin/deals", "/admin/client-hub"],
    );
    const matches = getNavigationSearchResults("Acme & Sons / +", restricted);
    assert.strictEqual(matches.length, 2);
    const target = new URL(matches[0].href, "https://example.test");
    assert.strictEqual(target.pathname, "/admin/deals");
    assert.strictEqual(target.searchParams.get("search"), "Acme & Sons / +");
    const hubTarget = new URL(matches[1].href, "https://example.test");
    assert.strictEqual(hubTarget.pathname, "/admin/client-hub");
    assert.strictEqual(hubTarget.searchParams.get("q"), "Acme & Sons / +");
    assert.strictEqual(
      getNavigationSearchResults("x".repeat(500), restricted)[0].label.includes(
        "x".repeat(201),
      ),
      false,
    );

    // Roles outside the Client Hub grant must never see the tab, its record
    // search entry, or its destination, even with other tabs permitted.
    const hubless: CurrentUserSession = {
      id: "hubless",
      email: "hubless@example.test",
      name: "Hubless Executive",
      role: "sales_executive",
    };
    const executiveHrefs = getNavigationSearchResults("", hubless).map(
      (item) => item.href,
    );
    assert.deepStrictEqual(executiveHrefs, [
      "/admin",
      "/admin/tasks",
      "/admin/leads",
      "/admin/deals",
      "/admin/works",
    ]);
    const hubMatches = getNavigationSearchResults("Client Hub", hubless);
    assert.ok(
      hubMatches.every((item) => !item.href.startsWith("/admin/client-hub")),
      "unauthorized roles must never receive client-hub routes",
    );
  });

  it("omits unavailable and zero task badges rather than fabricating a count", () => {
    const tasks = NAVIGATION_GROUPS.flatMap((group) => group.items).find(
      (item) => item.key === "tasks",
    );
    assert.strictEqual(tasks?.getBadge?.({}), null);
    assert.strictEqual(tasks?.getBadge?.({ dueTasksCount: 0 }), null);
    assert.strictEqual(tasks?.getBadge?.({ dueTasksCount: 12 })?.text, "12");
  });
  it("verifies NAVIGATION_GROUPS organizes all 10 canonical tabs by task", () => {
    assert.strictEqual(NAVIGATION_GROUPS.length, 2);

    const groupTitles = NAVIGATION_GROUPS.map((g) => g.groupTitle);
    assert.deepStrictEqual(groupTitles, ["Work", "Workspace"]);

    const allKeys = NAVIGATION_GROUPS.flatMap((g) => g.items.map((i) => i.key));
    assert.strictEqual(allKeys.length, 10);
    assert.deepStrictEqual(allKeys, [
      "command_center",
      "tasks",
      "ingestion",
      "leads",
      "deals",
      "works",
      "client_hub",
      "analytics",
      "users",
      "settings",
    ]);

    // Check that every registered CRM tab is accounted for
    CRM_TAB_REGISTRY.forEach((tab) => {
      assert.ok(
        allKeys.includes(tab.key),
        `Canonical tab '${tab.key}' must be present in NAVIGATION_GROUPS`,
      );
    });
  });

  it("validates navigation route paths map correctly to Next.js App Router workspace routes", () => {
    const flatItems = NAVIGATION_GROUPS.flatMap((g) => g.items);
    const pathMap = Object.fromEntries(flatItems.map((i) => [i.key, i.href]));

    assert.strictEqual(pathMap.command_center, "/admin");
    assert.strictEqual(pathMap.leads, "/admin/leads");
    assert.strictEqual(pathMap.deals, "/admin/deals");
    assert.strictEqual(pathMap.tasks, "/admin/tasks");
    assert.strictEqual(pathMap.works, "/admin/works");
    assert.strictEqual(pathMap.client_hub, "/admin/client-hub");
    assert.strictEqual(pathMap.analytics, "/admin/analytics");
    assert.strictEqual(pathMap.ingestion, "/admin/ingestion");
    assert.strictEqual(pathMap.users, "/admin/team");
    assert.strictEqual(pathMap.settings, "/admin/settings");
  });

  it("evaluates isTabAuthorized for an Admin user with undefined allowed_tabs", () => {
    const adminUser: CurrentUserSession = {
      id: "a0000000-0000-0000-0000-000000000001",
      email: "admin@marcaubi.com",
      name: "Super Admin",
      fullName: "Super Admin",
      role: "admin",
    };

    // Admin without explicit override should have access to all 10 tabs via ROLE_DEFAULT_TABS
    CRM_TAB_REGISTRY.forEach((tab) => {
      assert.strictEqual(
        isTabAuthorized(tab.key, adminUser),
        true,
        `Admin must have access to ${tab.key}`,
      );
    });
  });

  it("evaluates isTabAuthorized honoring granular allowed_tabs overrides", () => {
    const restrictedAdmin: CurrentUserSession = {
      id: "a0000000-0000-0000-0000-000000000002",
      email: "restricted@marcaubi.com",
      name: "Restricted User",
      fullName: "Restricted User",
      role: "sales_manager",
      allowed_tabs: ["command_center", "deals", "works"],
    };

    assert.strictEqual(
      isTabAuthorized("command_center", restrictedAdmin),
      true,
    );
    assert.strictEqual(isTabAuthorized("deals", restrictedAdmin), true);
    assert.strictEqual(isTabAuthorized("works", restrictedAdmin), true);
    assert.strictEqual(isTabAuthorized("leads", restrictedAdmin), false);
    assert.strictEqual(isTabAuthorized("analytics", restrictedAdmin), false);
    assert.strictEqual(isTabAuthorized("users", restrictedAdmin), false);
    assert.strictEqual(isTabAuthorized("settings", restrictedAdmin), false);
  });

  it("evaluates isTabAuthorized for Sales Executive using default role matrix", () => {
    const execUser: CurrentUserSession = {
      id: "e0000000-0000-0000-0000-000000000001",
      email: "exec@marcaubi.com",
      name: "Sales Exec",
      fullName: "Sales Exec",
      role: "sales_executive",
    };

    assert.strictEqual(isTabAuthorized("command_center", execUser), true);
    assert.strictEqual(isTabAuthorized("leads", execUser), true);
    assert.strictEqual(isTabAuthorized("deals", execUser), true);
    assert.strictEqual(isTabAuthorized("works", execUser), true);
    assert.strictEqual(isTabAuthorized("tasks", execUser), true);

    // Forbidden for sales executive by default, including the Client Hub
    assert.strictEqual(isTabAuthorized("client_hub", execUser), false);
    assert.strictEqual(isTabAuthorized("users", execUser), false);
    assert.strictEqual(isTabAuthorized("analytics", execUser), false);
    assert.strictEqual(isTabAuthorized("ingestion", execUser), false);
    assert.strictEqual(isTabAuthorized("settings", execUser), false);
  });

  it("evaluates isTabAuthorized for Viewer role using default role matrix", () => {
    const viewerUser: CurrentUserSession = {
      id: "v0000000-0000-0000-0000-000000000001",
      email: "viewer@marcaubi.com",
      name: "Finance Auditor",
      fullName: "Finance Auditor",
      role: "viewer",
    };

    assert.strictEqual(isTabAuthorized("command_center", viewerUser), true);
    assert.strictEqual(isTabAuthorized("leads", viewerUser), true);
    assert.strictEqual(isTabAuthorized("deals", viewerUser), true);
    assert.strictEqual(isTabAuthorized("works", viewerUser), true);
    assert.strictEqual(isTabAuthorized("analytics", viewerUser), true);

    // Forbidden for viewer by default, including the Client Hub
    assert.strictEqual(isTabAuthorized("client_hub", viewerUser), false);
    assert.strictEqual(isTabAuthorized("tasks", viewerUser), false);
    assert.strictEqual(isTabAuthorized("users", viewerUser), false);
    assert.strictEqual(isTabAuthorized("ingestion", viewerUser), false);
    assert.strictEqual(isTabAuthorized("settings", viewerUser), false);
  });

  it("evaluates isTabAuthorized for Sales Manager role using default role matrix", () => {
    const managerUser: CurrentUserSession = {
      id: "m0000000-0000-0000-0000-000000000001",
      email: "manager@marcaubi.com",
      name: "Sales Director",
      fullName: "Sales Director",
      role: "sales_manager",
    };

    assert.strictEqual(isTabAuthorized("command_center", managerUser), true);
    assert.strictEqual(isTabAuthorized("leads", managerUser), true);
    assert.strictEqual(isTabAuthorized("deals", managerUser), true);
    assert.strictEqual(isTabAuthorized("works", managerUser), true);
    assert.strictEqual(isTabAuthorized("client_hub", managerUser), true);
    assert.strictEqual(isTabAuthorized("tasks", managerUser), true);
    assert.strictEqual(isTabAuthorized("users", managerUser), true);
    assert.strictEqual(isTabAuthorized("analytics", managerUser), true);
    assert.strictEqual(isTabAuthorized("ingestion", managerUser), true);

    // Only settings forbidden for sales manager
    assert.strictEqual(isTabAuthorized("settings", managerUser), false);
  });

  it("denies explicitly empty tab overrides instead of falling back to role defaults", () => {
    const managerUser: CurrentUserSession = {
      id: "m0000000-0000-0000-0000-000000000099",
      email: "manager@marcaubi.com",
      name: "Manager User",
      fullName: "Manager User",
      role: "sales_manager",
      allowed_tabs: [],
    };

    assert.strictEqual(
      isTabAuthorized("users", managerUser),
      false,
      "An explicit empty override denies access",
    );
  });

  it("handles null or unauthenticated user defensively without throwing", () => {
    assert.strictEqual(isTabAuthorized("command_center", null), false);
    assert.strictEqual(isTabAuthorized("leads", undefined), false);
  });
});
