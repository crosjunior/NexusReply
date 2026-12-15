import { describe, expect, it } from "vitest";
import { resolveWorkspaceViewScope, type AccessibleCompany } from "./rules";

function makeCompany(overrides: Partial<AccessibleCompany> & { workspaceId: string; name: string }): AccessibleCompany {
  return {
    tradeName: null,
    cnpj: null,
    slug: null,
    isActive: true,
    accessLevel: "member",
    accessProfile: "atendente",
    groupNames: [],
    groupIds: [],
    groupLogoUrl: null,
    ...overrides,
  };
}

describe("resolveWorkspaceViewScope", () => {
  const companyA = makeCompany({ workspaceId: "ws-a", name: "Empresa Alfa", tradeName: "Alfa" });
  const companyB = makeCompany({ workspaceId: "ws-b", name: "Empresa Beta", tradeName: "Beta" });
  const companyC = makeCompany({ workspaceId: "ws-c", name: "Empresa Gama" });

  it("trava usuário comum em modo empresa única mesmo se cookie pedir workspace", () => {
    const res = resolveWorkspaceViewScope({
      accessibleCompanies: [makeCompany({ workspaceId: "ws-a", name: "Empresa Alfa", accessLevel: "member" })],
      activeWorkspaceId: "ws-a",
      rawViewMode: "workspace",
      rawSelectedIds: "ws-a,ws-b",
      isSuperAdmin: false,
      hasManagedGroup: false,
    });

    expect(res.isWorkspaceAdmin).toBe(false);
    expect(res.viewMode).toBe("company");
    expect(res.selectedWorkspaceIds).toEqual(["ws-a"]);
    expect(res.companyNameById).toEqual({ "ws-a": "Empresa Alfa" });
  });

  it("admin do workspace em modo consolidado sem filtro recebe todas as empresas acessíveis", () => {
    const res = resolveWorkspaceViewScope({
      accessibleCompanies: [
        { ...companyA, accessLevel: "group_admin", groupNames: ["Holding Central"] },
        { ...companyB, accessLevel: "group_admin", groupNames: ["Holding Central"] },
        { ...companyC, accessLevel: "group_readonly", groupNames: ["Holding Central"] },
      ],
      activeWorkspaceId: "ws-a",
      rawViewMode: "workspace",
      rawSelectedIds: "",
    });

    expect(res.isWorkspaceAdmin).toBe(true);
    expect(res.viewMode).toBe("workspace");
    expect(res.selectedWorkspaceIds).toEqual(["ws-a", "ws-b", "ws-c"]);
    expect(res.companyNameById).toEqual({
      "ws-a": "Alfa",
      "ws-b": "Beta",
      "ws-c": "Empresa Gama",
    });
  });

  it("admin do workspace em modo consolidado respeita subconjunto válido do cookie", () => {
    const res = resolveWorkspaceViewScope({
      accessibleCompanies: [
        { ...companyA, accessLevel: "admin" },
        { ...companyB, accessLevel: "admin" },
        { ...companyC, accessLevel: "admin" },
      ],
      activeWorkspaceId: "ws-a",
      rawViewMode: "workspace",
      rawSelectedIds: "ws-b,ws-c,ws-b",
    });

    expect(res.isWorkspaceAdmin).toBe(true);
    expect(res.viewMode).toBe("workspace");
    expect(res.selectedWorkspaceIds).toEqual(["ws-b", "ws-c"]);
  });

  it("descarta IDs externos/não autorizados no cookie e faz fallback seguro quando nada resta", () => {
    const companies = [
      { ...companyA, accessLevel: "group_admin" as const },
      { ...companyB, accessLevel: "group_admin" as const },
    ];

    const partial = resolveWorkspaceViewScope({
      accessibleCompanies: companies,
      activeWorkspaceId: "ws-a",
      rawViewMode: "workspace",
      rawSelectedIds: "ws-b,ws-terceiro-malicioso",
    });
    expect(partial.selectedWorkspaceIds).toEqual(["ws-b"]);

    const allInvalid = resolveWorkspaceViewScope({
      accessibleCompanies: companies,
      activeWorkspaceId: "ws-a",
      rawViewMode: "workspace",
      rawSelectedIds: "ws-externo-1,ws-externo-2",
    });
    expect(allInvalid.selectedWorkspaceIds).toEqual(["ws-a", "ws-b"]);
  });

  it("admin do workspace em modo empresa retorna apenas a empresa ativa", () => {
    const res = resolveWorkspaceViewScope({
      accessibleCompanies: [
        { ...companyA, accessLevel: "group_admin" },
        { ...companyB, accessLevel: "group_admin" },
      ],
      activeWorkspaceId: "ws-b",
      rawViewMode: "company",
      rawSelectedIds: "ws-a,ws-b",
      isSuperAdmin: true,
    });

    expect(res.isWorkspaceAdmin).toBe(true);
    expect(res.viewMode).toBe("company");
    expect(res.selectedWorkspaceIds).toEqual(["ws-b"]);
  });
});
