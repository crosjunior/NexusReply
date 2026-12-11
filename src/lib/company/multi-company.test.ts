import { describe, expect, it } from "vitest";
import { wouldRemoveLastAdmin } from "@/lib/crm/rbac";
import {
  accessLevelLabel,
  canApproveGroupLink,
  canMutateCompany,
  filterActiveCompanies,
  normalizeCnpjDigits,
  resolveEffectiveAccessLevel,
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
});
