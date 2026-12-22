import { describe, expect, it } from "vitest";
import {
  ACCESS_MATRIX,
  DASHBOARD_ROLE_META,
  getWidgetPermission,
  normalizeBrandName,
  normalizePhoneE164,
  resolveDashboardRole,
} from "./roles";
import { resolveMeetingRoutingDecision, type BrandRuleMatch } from "./meeting-routing";

describe("Painéis por Perfil — Matriz de Acesso (Seção 2)", () => {
  it("bloqueia métricas globais, aprovações, distribuição, marcas, triagem e PDF para Executivo Comercial", () => {
    expect(getWidgetPermission("commercial_executive", "kpi_goal_global")).toBe("none");
    expect(getWidgetPermission("commercial_executive", "kpi_goal_individual")).toBe("execute");
    expect(getWidgetPermission("commercial_executive", "pending_approvals")).toBe("none");
    expect(getWidgetPermission("commercial_executive", "distribution_queue")).toBe("none");
    expect(getWidgetPermission("commercial_executive", "brand_assignments")).toBe("none");
    expect(getWidgetPermission("commercial_executive", "triage_queue")).toBe("none");
    expect(getWidgetPermission("commercial_executive", "demand_radar")).toBe("none");
    expect(getWidgetPermission("commercial_executive", "export_pdf")).toBe("none");
    expect(DASHBOARD_ROLE_META.commercial_executive.canExportPdf).toBe(false);
    expect(DASHBOARD_ROLE_META.commercial_executive.canUseChatInteractive).toBe(true);
  });

  it("configura Diretoria com aprovações e PDF em execução e chat/distribuição/marcas em leitura", () => {
    expect(getWidgetPermission("director", "pending_approvals")).toBe("execute");
    expect(getWidgetPermission("director", "export_pdf")).toBe("execute");
    expect(getWidgetPermission("director", "chat_drawer")).toBe("read");
    expect(getWidgetPermission("director", "distribution_queue")).toBe("read");
    expect(getWidgetPermission("director", "brand_assignments")).toBe("read");
    expect(DASHBOARD_ROLE_META.director.canUseChatInteractive).toBe(false);
    expect(DASHBOARD_ROLE_META.director.canExportPdf).toBe(true);
  });

  it("configura Gerente Comercial com distribuição, marcas, chat e PDF ativos e aprovações apenas leitura", () => {
    expect(getWidgetPermission("commercial_manager", "distribution_queue")).toBe("execute");
    expect(getWidgetPermission("commercial_manager", "brand_assignments")).toBe("execute");
    expect(getWidgetPermission("commercial_manager", "chat_drawer")).toBe("execute");
    expect(getWidgetPermission("commercial_manager", "export_pdf")).toBe("execute");
    expect(getWidgetPermission("commercial_manager", "pending_approvals")).toBe("read");
  });

  it("configura Analista Comercial sem metas/pipeline/PDF e com triagem, cadência e radar ativos", () => {
    expect(getWidgetPermission("commercial_analyst", "kpi_goal_global")).toBe("none");
    expect(getWidgetPermission("commercial_analyst", "kpi_pipeline")).toBe("none");
    expect(getWidgetPermission("commercial_analyst", "export_pdf")).toBe("none");
    expect(getWidgetPermission("commercial_analyst", "triage_queue")).toBe("execute");
    expect(getWidgetPermission("commercial_analyst", "demand_radar")).toBe("execute");
    expect(getWidgetPermission("commercial_analyst", "chat_drawer")).toBe("execute");
    expect(Object.keys(ACCESS_MATRIX).length).toBeGreaterThanOrEqual(18);
  });
});

describe("resolveDashboardRole — isolamento RBAC e preview de admin", () => {
  it("impede que Executivo Comercial (ou legado atendente) sobrescreva o perfil via previewRole", () => {
    const resCanonical = resolveDashboardRole({
      rawAccessProfile: "commercial_executive",
      profile: "atendente",
      previewRole: "director",
    });
    expect(resCanonical.role).toBe("commercial_executive");
    expect(resCanonical.canSwitchRolePreview).toBe(false);
    expect(resCanonical.isPreview).toBe(false);

    const resLegacy = resolveDashboardRole({
      rawAccessProfile: "atendente",
      profile: "atendente",
      legacyRole: "agent",
      previewRole: "commercial_manager",
    });
    expect(resLegacy.role).toBe("commercial_executive");
    expect(resLegacy.canSwitchRolePreview).toBe(false);
  });

  it("mapeia corretamente perfis canônicos e legados", () => {
    expect(
      resolveDashboardRole({ rawAccessProfile: "director", profile: "diretor" }).role,
    ).toBe("director");
    expect(
      resolveDashboardRole({ rawAccessProfile: "commercial_manager", profile: "gestor" }).role,
    ).toBe("commercial_manager");
    expect(
      resolveDashboardRole({ rawAccessProfile: "commercial_analyst", profile: "analista" }).role,
    ).toBe("commercial_analyst");
  });

  it("permite previewRole por padrão para administrador, diretor, gestor e superAdmin (nunca para demais perfis)", () => {
    const adminPreview = resolveDashboardRole({
      rawAccessProfile: "administrador",
      profile: "administrador",
      previewRole: "commercial_executive",
    });
    expect(adminPreview.role).toBe("commercial_executive");
    expect(adminPreview.canSwitchRolePreview).toBe(true);
    expect(adminPreview.isPreview).toBe(true);

    const directorPreview = resolveDashboardRole({
      rawAccessProfile: "diretor",
      profile: "diretor",
      previewRole: "commercial_manager",
    });
    expect(directorPreview.role).toBe("commercial_manager");
    expect(directorPreview.canSwitchRolePreview).toBe(true);

    const managerPreview = resolveDashboardRole({
      rawAccessProfile: "gestor",
      profile: "gestor",
      previewRole: "commercial_analyst",
    });
    expect(managerPreview.role).toBe("commercial_analyst");
    expect(managerPreview.canSwitchRolePreview).toBe(true);

    const analystBlocked = resolveDashboardRole({
      rawAccessProfile: "analista",
      profile: "analista",
      previewRole: "director",
    });
    expect(analystBlocked.role).toBe("commercial_analyst");
    expect(analystBlocked.canSwitchRolePreview).toBe(false);

    const customDisabled = resolveDashboardRole({
      rawAccessProfile: "gestor",
      profile: "gestor",
      previewRole: "director",
      settings: { dashboard_role_switcher_profiles: ["administrador"] },
    });
    expect(customDisabled.role).toBe("commercial_manager");
    expect(customDisabled.canSwitchRolePreview).toBe(false);

    const groupViewer = resolveDashboardRole({
      rawAccessProfile: "administrador",
      profile: "administrador",
      isReadOnlyGroupViewer: true,
      previewRole: "commercial_manager",
    });
    expect(groupViewer.role).toBe("director");
    expect(groupViewer.canSwitchRolePreview).toBe(false);
  });
});

describe("Normalização de marca e telefone", () => {
  it("normaliza acentos, caixa e espaços de nomes de marcas", () => {
    expect(normalizeBrandName("  Café do Ponto — São Paulo  ")).toBe(
      "cafe do ponto — sao paulo",
    );
    expect(normalizeBrandName("O Boticário")).toBe("o boticario");
  });

  it("normaliza telefones brasileiros para E.164", () => {
    expect(normalizePhoneE164("(13) 99999-8877")).toBe("+5513999998877");
    expect(normalizePhoneE164("5511988887766")).toBe("+5511988887766");
    expect(normalizePhoneE164("+1 (415) 555-2671")).toBe("+14155552671");
  });
});

describe("Motor de Roteamento de Reuniões — Árvore de Decisão (Seção 5.2)", () => {
  const fixedNow = new Date("2026-06-15T14:00:00.000Z");
  const expectedSla = "2026-06-15T16:00:00.000Z";

  const rules: BrandRuleMatch[] = [
    {
      id: "rule-1",
      brand_name: "Café do Ponto",
      normalized_name: "cafe do ponto",
      executive_user_id: "exec-1",
      is_active: true,
    },
    {
      id: "rule-inactive",
      brand_name: "Marca Inativa",
      normalized_name: "marca inativa",
      executive_user_id: "exec-2",
      is_active: false,
    },
  ];

  it("CASO A: marca com match ativo (ignora acento/caixa) vai direto para a agenda do Executivo", () => {
    const decision = resolveMeetingRoutingDecision({
      hasBrand: true,
      brandName: "  CAFÉ DO PONTO ",
      brandRules: rules,
      now: fixedNow,
    });

    expect(decision.route).toBe("matched_executive");
    expect(decision.status).toBe("confirmed");
    expect(decision.assignedUserId).toBe("exec-1");
    expect(decision.matchedRuleId).toBe("rule-1");
    expect(decision.slaAssignDueAt).toBeNull();
  });

  it("CASO B: marca inativa ou sem executivo cadastrado vai para Caixa de Distribuição com SLA 2h", () => {
    const decisionInactive = resolveMeetingRoutingDecision({
      hasBrand: true,
      brandName: "Marca Inativa",
      brandRules: rules,
      now: fixedNow,
    });
    expect(decisionInactive.route).toBe("manager_distribution_box");
    expect(decisionInactive.status).toBe("pending_assignment");
    expect(decisionInactive.assignedUserId).toBeNull();
    expect(decisionInactive.slaAssignDueAt).toBe(expectedSla);

    const decisionNewBrand = resolveMeetingRoutingDecision({
      hasBrand: true,
      brandName: "Nova Cafeteria Gourmet",
      brandRules: rules,
      now: fixedNow,
    });
    expect(decisionNewBrand.route).toBe("manager_distribution_box");
    expect(decisionNewBrand.status).toBe("pending_assignment");
    expect(decisionNewBrand.slaAssignDueAt).toBe(expectedSla);
    expect(decisionNewBrand.tagLabel).toContain("Nova Cafeteria Gourmet");
  });

  it("CASO B: lead sem marca classifica corretamente franquia vs novo negócio com SLA 2h", () => {
    const franchise = resolveMeetingRoutingDecision({
      hasBrand: false,
      lookingForFranchise: true,
      brandRules: rules,
      now: fixedNow,
    });
    expect(franchise.route).toBe("manager_distribution_box");
    expect(franchise.status).toBe("pending_assignment");
    expect(franchise.slaAssignDueAt).toBe(expectedSla);
    expect(franchise.tagLabel).toBe("Sem marca • Procura franquia");

    const independent = resolveMeetingRoutingDecision({
      hasBrand: false,
      lookingForFranchise: false,
      brandRules: rules,
      now: fixedNow,
    });
    expect(independent.route).toBe("manager_distribution_box");
    expect(independent.tagLabel).toBe("Sem marca • Novo negócio");
  });
});
