import { describe, expect, it } from "vitest";
import {
  PROFILE_ACCESS_RULES,
  getProfileAccessPolicy,
  getProfileActionFlags,
  isRouteAllowedForProfile,
} from "@/lib/crm/profile-access";

describe("profile-access policy & route guard", () => {
  it("keeps commercial_executive strictly limited to its simplified workspace", () => {
    const policy = getProfileAccessPolicy("commercial_executive");
    expect(policy.key).toBe("commercial_executive");
    expect(policy.allowedHrefs).toEqual([
      "/app",
      "/app/inbox?area=commercial",
      "/app/contacts",
      "/app/deals",
      "/app/calendar",
      "/app/crm/activities",
    ]);

    expect(isRouteAllowedForProfile("/app", policy.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/inbox", policy.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/contacts/123", policy.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/deals/abc", policy.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/calendar", policy.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/crm/activities", policy.allowedHrefs)).toBe(true);

    // Blocked direct URLs
    for (const blocked of [
      "/app/company",
      "/app/agents",
      "/app/cms",
      "/app/reports",
      "/app/admin",
      "/app/admin/errors",
      "/app/automations",
      "/app/imports",
      "/app/tickets",
      "/app/lead-intelligence",
      "/app/crm/companies",
    ]) {
      expect(isRouteAllowedForProfile(blocked, policy.allowedHrefs)).toBe(false);
    }
  });

  it("defines exact allowlists for commercial_analyst, commercial_manager, diretor, and atendente", () => {
    const analyst = getProfileAccessPolicy("commercial_analyst");
    expect(analyst.allowedHrefs).toEqual([
      "/app",
      "/app/inbox?area=commercial",
      "/app/contacts",
      "/app/lead-intelligence",
      "/app/deals",
      "/app/calendar",
      "/app/crm/activities",
      "/app/forms",
    ]);
    expect(isRouteAllowedForProfile("/app/forms", analyst.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/reports", analyst.allowedHrefs)).toBe(false);
    expect(isRouteAllowedForProfile("/app/company", analyst.allowedHrefs)).toBe(false);

    const manager = getProfileAccessPolicy("commercial_manager");
    expect(manager.allowedHrefs).toEqual([
      "/app",
      "/app/inbox?area=commercial",
      "/app/contacts",
      "/app/deals",
      "/app/lead-intelligence",
      "/app/crm/companies",
      "/app/crm/products",
      "/app/calendar",
      "/app/crm/activities",
      "/app/reports",
      "/app/imports",
    ]);
    expect(isRouteAllowedForProfile("/app/reports", manager.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/imports", manager.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/agents", manager.allowedHrefs)).toBe(false);
    expect(isRouteAllowedForProfile("/app/company", manager.allowedHrefs)).toBe(false);

    const director = getProfileAccessPolicy("director");
    expect(director.key).toBe("diretor");
    expect(director.allowedHrefs).toEqual([
      "/app",
      "/app/deals",
      "/app/lead-intelligence",
      "/app/crm/companies",
      "/app/calendar",
      "/app/reports",
      "/app/cms",
    ]);
    expect(isRouteAllowedForProfile("/app/cms/pages", director.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/company", director.allowedHrefs)).toBe(false);
    expect(isRouteAllowedForProfile("/app/inbox", director.allowedHrefs)).toBe(false);

    const atendente = getProfileAccessPolicy("atendente");
    expect(atendente.allowedHrefs).toEqual([
      "/app",
      "/app/inbox?area=commercial",
      "/app/inbox?area=relationship",
      "/app/inbox?area=public",
      "/app/tickets",
      "/app/contacts",
      "/app/calendar",
      "/app/templates",
    ]);
    expect(isRouteAllowedForProfile("/app/tickets/42", atendente.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/templates", atendente.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/deals", atendente.allowedHrefs)).toBe(false);
    expect(isRouteAllowedForProfile("/app/reports", atendente.allowedHrefs)).toBe(false);
  });

  it("allows unrestricted routes for administrador and superAdmin", () => {
    const adminPolicy = getProfileAccessPolicy("administrador");
    expect(adminPolicy.allowedHrefs).toBe("*");
    expect(isRouteAllowedForProfile("/app/company", adminPolicy.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/admin", adminPolicy.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/agents", [], true)).toBe(true);
  });

  it("falls back safely for unknown/legacy profiles", () => {
    const custom = getProfileAccessPolicy("visualizador");
    expect(custom.key).toBe("default");
    expect(isRouteAllowedForProfile("/app", custom.allowedHrefs)).toBe(true);
    expect(isRouteAllowedForProfile("/app/company", custom.allowedHrefs)).toBe(false);
    expect(isRouteAllowedForProfile("/app/admin", custom.allowedHrefs)).toBe(false);
  });

  it("exposes accurate action flags per profile", () => {
    expect(getProfileActionFlags("administrador")).toEqual(PROFILE_ACCESS_RULES.administrador.actions);
    expect(getProfileActionFlags("administrador").canDeleteRecords).toBe(true);
    expect(getProfileActionFlags("administrador").canManageSettings).toBe(true);

    expect(getProfileActionFlags("diretor")).toMatchObject({
      canApproveDeals: true,
      canEditGoals: true,
      canExportReports: true,
      canManageCms: true,
      canViewTeamPerformance: true,
      canDeleteRecords: false,
      canManageSettings: false,
    });

    expect(getProfileActionFlags("commercial_manager")).toMatchObject({
      canApproveDeals: true,
      canAssignLeads: true,
      canEditGoals: true,
      canExportReports: true,
      canViewTeamPerformance: true,
      canDeleteRecords: false,
      canManageAgents: false,
    });

    expect(getProfileActionFlags("commercial_executive")).toMatchObject({
      canApproveDeals: false,
      canAssignLeads: false,
      canEditGoals: false,
      canExportReports: false,
      canDeleteRecords: false,
      canManageCalendar: true,
    });

    expect(getProfileActionFlags("commercial_analyst")).toMatchObject({
      canAssignLeads: true,
      canExportReports: true,
      canApproveDeals: false,
      canDeleteRecords: false,
    });

    expect(getProfileActionFlags("atendente")).toMatchObject({
      canApproveDeals: false,
      canAssignLeads: false,
      canExportReports: false,
      canManageCalendar: true,
      canDeleteRecords: false,
    });
  });

  it("always allows /app home and handles trailing slashes and query strings", () => {
    expect(isRouteAllowedForProfile("/app/", ["/app/deals"])).toBe(true);
    expect(isRouteAllowedForProfile("/app/deals?stage=open", ["/app/deals"])).toBe(true);
    expect(isRouteAllowedForProfile("/app/deals-extra", ["/app/deals"])).toBe(false);
  });
});
