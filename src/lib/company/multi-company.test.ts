import { describe, expect, it } from "vitest";
import { wouldRemoveLastAdmin } from "@/lib/crm/rbac";
import {
  accessLevelLabel,
  canApproveGroupLink,
  canEditOwnedRecord,
  canMutateCompany,
  filterActiveCompanies,
  formatOwnershipBadge,
  normalizeCnpjDigits,
  resolveEffectiveAccessLevel,
  resolveRecordOwnership,
} from "./rules";

describe("Multi-Empresa & Workspaces (Grupos)", () => {
  it("normaliza CNPJ formatado para 14 dígitos e rejeita inválidos", () => {
    expect(normalizeCnpjDigits("12.345.678/0001-99")).toBe("12345678000199");
    expect(normalizeCnpjDigits("12345")).toBeNull();
    expect(normalizeCnpjDigits("")).toBeNull();
  });

  it("bloqueia mutações quando visualização via Grupo está em modo somente leitura", () => {
    expect(canMutateCompany("group_readonly")).toBe(false);
    expect(canMutateCompany("admin")).toBe(true);
    expect(canMutateCompany("group_admin")).toBe(true);
    expect(canMutateCompany("member")).toBe(true);
  });

  it("resolve nível efetivo de acesso respeitando vínculo direto e do grupo", () => {
    expect(
      resolveEffectiveAccessLevel({ groupLinkMode: "read_only" }),
    ).toBe("group_readonly");

    expect(
      resolveEffectiveAccessLevel({ groupLinkMode: "full_admin" }),
    ).toBe("group_admin");

    expect(
      resolveEffectiveAccessLevel({
        directRole: "owner",
        directAccessProfile: "administrador",
        directStatus: "active",
        groupLinkMode: "read_only",
      }),
    ).toBe("admin");

    expect(
      resolveEffectiveAccessLevel({
        directRole: "member",
        directAccessProfile: "atendente",
        directStatus: "suspended",
        groupLinkMode: "read_only",
      }),
    ).toBe("group_readonly");
  });

  it("exige aprovação do lado correto conforme direção do vínculo", () => {
    // Convite do grupo para empresa -> somente Admin da empresa aprova
    expect(
      canApproveGroupLink({
        direction: "group_invite",
        isGroupAdmin: true,
        isCompanyAdmin: false,
      }),
    ).toBe(false);
    expect(
      canApproveGroupLink({
        direction: "group_invite",
        isGroupAdmin: false,
        isCompanyAdmin: true,
      }),
    ).toBe(true);

    // Pedido da empresa para entrar no grupo -> somente Admin do grupo aprova
    expect(
      canApproveGroupLink({
        direction: "company_request",
        isGroupAdmin: false,
        isCompanyAdmin: true,
      }),
    ).toBe(false);
    expect(
      canApproveGroupLink({
        direction: "company_request",
        isGroupAdmin: true,
        isCompanyAdmin: false,
      }),
    ).toBe(true);
  });

  it("impede remoção ou rebaixamento do último Administrador ativo da empresa", () => {
    const members = [
      { user_id: "u1", access_profile: "administrador", status: "active" },
      { user_id: "u2", access_profile: "atendente", status: "active" },
    ];
    expect(wouldRemoveLastAdmin(members, "u1", { access_profile: "gestor" })).toBe(true);
    expect(wouldRemoveLastAdmin(members, "u1", { status: "suspended" })).toBe(true);
    expect(wouldRemoveLastAdmin(members, "u2", { status: "suspended" })).toBe(false);

    expect(accessLevelLabel("group_readonly")).toBe("Somente leitura");
    expect(accessLevelLabel("admin")).toBe("Admin da empresa");
  });

  it("oculta empresas desativadas da listagem operacional da aplicação", () => {
    const companies = [
      { id: "1", name: "Villamar Shopping", isActive: true },
      { id: "2", name: "Praiamar Shopping", isActive: false },
      { id: "3", name: "Brisamar Shopping", isActive: false },
      { id: "4", name: "Praiamar Corporate", isActive: false },
      { id: "5", name: "Legado sem flag" },
    ];
    const active = filterActiveCompanies(companies);
    expect(active.map((c) => c.name)).toEqual(["Villamar Shopping", "Legado sem flag"]);
  });

  it("resolve domínio de empresa, múltiplas empresas e workspace com bloqueio de permissões", () => {
    const groups = [{ id: "grp-1", name: "Grupo Mendes", companyIds: ["ws-1", "ws-2"] }];

    // Contato/Lead sem compartilhamento: força scope "company"
    expect(
      resolveRecordOwnership({
        requestedWorkspaceId: "ws-2",
        requestedScope: "workspace_group",
        requestedSharedIds: ["ws-1"],
        activeWorkspaceId: "ws-1",
        writableCompanyIds: ["ws-1", "ws-2"],
        managedGroups: groups,
        allowSharing: false,
      }),
    ).toEqual({
      workspaceId: "ws-2",
      visibilityScope: "company",
      sharedWorkspaceIds: [],
      ownerGroupId: null,
    });

    // Seleção de múltiplas empresas deduplica e remove a própria dona
    expect(
      resolveRecordOwnership({
        requestedWorkspaceId: "ws-1",
        requestedScope: "selected_companies",
        requestedSharedIds: ["ws-1", "ws-2", "ws-2", "ws-3"],
        activeWorkspaceId: "ws-1",
        writableCompanyIds: ["ws-1", "ws-2"],
        managedGroups: groups,
        allowSharing: true,
      }),
    ).toEqual({
      workspaceId: "ws-1",
      visibilityScope: "selected_companies",
      sharedWorkspaceIds: ["ws-2", "ws-3"],
      ownerGroupId: null,
    });

    // Workspace completo exige que o usuário administre o grupo
    expect(() =>
      resolveRecordOwnership({
        requestedWorkspaceId: "ws-1",
        requestedScope: "workspace_group",
        activeWorkspaceId: "ws-1",
        writableCompanyIds: ["ws-1"],
        managedGroups: [],
        allowSharing: true,
      }),
    ).toThrow();

    // Edição somente quando empresa dona está nas graváveis
    expect(canEditOwnedRecord({ recordWorkspaceId: "ws-2", writableCompanyIds: ["ws-1"], canEditActive: true })).toBe(
      false,
    );
    expect(canEditOwnedRecord({ recordWorkspaceId: "ws-1", writableCompanyIds: ["ws-1"], canEditActive: true })).toBe(
      true,
    );

    expect(
      formatOwnershipBadge({
        recordWorkspaceId: "ws-1",
        activeWorkspaceId: "ws-1",
        visibilityScope: "workspace_group",
        ownerCompanyName: "Villamar Shopping",
        ownerGroupName: "Grupo Mendes",
      }),
    ).toBe("Workspace: Grupo Mendes");
  });
});
