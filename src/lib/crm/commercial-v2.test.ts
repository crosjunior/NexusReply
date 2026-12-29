import { describe, expect, it } from "vitest";
import { canTransferContacts } from "@/lib/crm/profile-access";
import { computeProfileCompleteness } from "@/lib/company/rules";
import { buildPublicExecutiveCard } from "@/lib/meetings/executive-card";
import { computeAblReconciliation, computeSegmentFloorMix } from "@/lib/crm/products";
import {
  aggregateFormQuestionResults,
  buildFranchiseExpansionTemplateFields,
} from "@/lib/forms/engine";
import { searchHelpGlossary } from "@/lib/help/knowledge-glossary";

describe("canTransferContacts — transferência exclusiva", () => {
  it("permite Administrador, Diretor, Gerente e SuperAdmin", () => {
    expect(canTransferContacts({ profile: "administrador", isSuperAdmin: false, isReadOnlyGroupViewer: false })).toBe(true);
    expect(canTransferContacts({ profile: "diretor", isSuperAdmin: false, isReadOnlyGroupViewer: false })).toBe(true);
    expect(canTransferContacts({ profile: "gestor", isSuperAdmin: false, isReadOnlyGroupViewer: false })).toBe(true);
    expect(canTransferContacts({ profile: "atendente", isSuperAdmin: true, isReadOnlyGroupViewer: false })).toBe(true);
  });

  it("bloqueia Executivo/Atendente, Analista, Visualizador e modo somente leitura", () => {
    expect(canTransferContacts({ profile: "atendente", isSuperAdmin: false, isReadOnlyGroupViewer: false })).toBe(false);
    expect(canTransferContacts({ profile: "analista", isSuperAdmin: false, isReadOnlyGroupViewer: false })).toBe(false);
    expect(canTransferContacts({ profile: "visualizador", isSuperAdmin: false, isReadOnlyGroupViewer: false })).toBe(false);
    expect(canTransferContacts({ profile: "administrador", isSuperAdmin: true, isReadOnlyGroupViewer: true })).toBe(false);
  });
});

describe("computeProfileCompleteness", () => {
  it("calcula porcentagem e completude mínima corretamente", () => {
    const partial = computeProfileCompleteness({ full_name: "Ana Souza", job_title: "Executiva" });
    expect(partial.isComplete).toBe(false);
    expect(partial.percent).toBe(33);

    const complete = computeProfileCompleteness({
      full_name: "Ana Souza",
      job_title: "Executiva",
      department: "Comercial",
      phone: "13999999999",
      avatar_url: "https://example.com/a.webp",
      bio: "<p>Especialista em locação</p>",
    });
    expect(complete.isComplete).toBe(true);
    expect(complete.percent).toBe(100);
  });
});

describe("buildPublicExecutiveCard — consentimento LGPD", () => {
  it("exibe foto, bio e contatos quando há consentimento público", () => {
    const card = buildPublicExecutiveCard({
      fullName: "Ana Souza",
      jobTitle: "Executiva de Locação",
      department: "Comercial",
      avatarUrl: "https://example.com/ana.webp",
      bio: "<p>10 anos no varejo</p><script>alert(1)</script>",
      phone: "13999999999",
      email: "ana@shopping.com",
      publicProfileConsent: true,
    });
    expect(card.consent_public).toBe(true);
    expect(card.avatar_url).toBe("https://example.com/ana.webp");
    expect(card.bio_html).toContain("10 anos no varejo");
    expect(card.bio_html).not.toContain("<script>");
    expect(card.phone).toBe("13999999999");
  });

  it("oculta foto, bio, telefone e e-mail sem consentimento", () => {
    const card = buildPublicExecutiveCard({
      fullName: "Ana Souza",
      jobTitle: "Executiva de Locação",
      department: "Comercial",
      avatarUrl: "https://example.com/ana.webp",
      bio: "<p>Bio privada</p>",
      phone: "13999999999",
      email: "ana@shopping.com",
      publicProfileConsent: false,
    });
    expect(card.consent_public).toBe(false);
    expect(card.full_name).toBe("Ana Souza");
    expect(card.job_title).toBe("Executiva de Locação");
    expect(card.avatar_url).toBeNull();
    expect(card.bio_html).toBeNull();
    expect(card.phone).toBeNull();
    expect(card.email).toBeNull();
  });
});

describe("Produtos unificados — conciliação ABL e Mix Segmento × Piso", () => {
  it("identifica match, divergência > 0,01 m² e nova unidade", () => {
    const diffs = computeAblReconciliation(
      [
        { id: "1", name: "Loja 101", unit_code: "SUC-101", area_m2: 100 },
        { id: "2", name: "Loja 102", unit_code: "SUC-102", area_m2: 80 },
      ],
      [
        { unit_code: "suc-101", official_area_m2: 100.0 },
        { unit_code: "SUC-102", official_area_m2: 85.5 },
        { unit_code: "SUC-103", official_area_m2: 60 },
      ],
    );
    expect(diffs[0].status).toBe("match");
    expect(diffs[1].status).toBe("divergent");
    expect(diffs[1].diff_m2).toBe(5.5);
    expect(diffs[2].status).toBe("new_unit");
  });

  it("agrega corretamente o Mix Segmento × Piso", () => {
    const mix = computeSegmentFloorMix([
      { segment: "Alimentação", floor_label: "L1", area_m2: 50 },
      { segment: "Alimentação", floor_label: "L1", area_m2: 70 },
      { segment: "Moda", floor_label: "L2", area_m2: 100 },
    ]);
    expect(mix.grandTotalCount).toBe(3);
    expect(mix.grandTotalAreaM2).toBe(220);
    expect(mix.segments[0].segment).toBe("Alimentação");
    expect(mix.segments[0].byFloor["L1"]).toEqual({ count: 2, areaM2: 120 });
  });
});

describe("Formulários v2 — template e agregação", () => {
  it("gera template de Franquia & Expansão com perguntas condicionais", () => {
    const fields = buildFranchiseExpansionTemplateFields();
    const profileField = fields.find((f) => f.key === "franchise_profile");
    expect(profileField?.options).toContain("Já sou franqueado e busco expansão");
    expect(fields.find((f) => f.key === "existing_units_count")?.conditional).toBeTruthy();
  });

  it("calcula distribuição percentual apenas de respostas concluídas", () => {
    const fields = buildFranchiseExpansionTemplateFields();
    const results = aggregateFormQuestionResults(fields, [
      { status: "completed", answers: { franchise_profile: "Marca própria / operação independente" } },
      { status: "completed", answers: { franchise_profile: "Marca própria / operação independente" } },
      { status: "completed", answers: { franchise_profile: "Já sou franqueado e busco expansão" } },
      { status: "abandoned", answers: { franchise_profile: "Franqueadora (expansão direta da rede)" } },
    ]);
    const dist = results.find((r) => r.fieldKey === "franchise_profile");
    expect(dist?.totalResponses).toBe(3);
    expect(dist?.options[0]).toEqual({
      option: "Marca própria / operação independente",
      count: 2,
      pct: 67,
    });
  });
});

describe("searchHelpGlossary — ajuda e busca filtradas por perfil", () => {
  it("retorna explicações relevantes para Admin/acesso total", () => {
    const res = searchHelpGlossary("conciliacao abl", ["*"], false);
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].id).toBe("conciliacao-abl");
  });

  it("oculta itens de telas não permitidas ao perfil do usuário", () => {
    const res = searchHelpGlossary("conciliacao abl", ["/app", "/app/contacts"], false);
    expect(res.some((r) => r.id === "conciliacao-abl")).toBe(false);

    const profileRes = searchHelpGlossary("perfil de acesso", ["/app", "/app/contacts"], false);
    expect(profileRes.some((r) => r.id === "perfil-acesso")).toBe(true);
  });
});
