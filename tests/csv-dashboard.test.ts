import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  admin: vi.fn(),
}));
vi.mock("@/lib/cms/links", () => ({
  getTrackedLinksStats: vi.fn(),
}));

import {
  normalizeAuthorizedEmail,
  normalizeWhatsappE164,
  parseAuthorizedContactsCsv,
  type EmpreendimentoLookupEntry,
} from "../src/lib/security/authorized-contacts-csv";
import {
  calculateEconomiaAtendimento,
  calculateTicketsWithinSlaPercent,
  resolveDashboardDateRange,
  type CostConfigItem,
} from "../src/lib/cms/recurrence-dashboard";

const SAMPLE_EMPS: EmpreendimentoLookupEntry[] = [
  { id: "emp-praiamar", slug: "praiamarshopping", nome: "Praiamar Shopping" },
  { id: "emp-corporate", slug: "praiamarcorporate", nome: "Praiamar Corporate" },
  { id: "emp-brisamar", slug: "brisamar", nome: "Brisamar Shopping" },
];

describe("CSV Importer — Contatos Autorizados", () => {
  it("normaliza e-mail para lowercase/trim e WhatsApp para E.164 com prefixo 55", () => {
    expect(normalizeAuthorizedEmail("  Mariana.Souza@Loja.COM.BR  ")).toBe("mariana.souza@loja.com.br");

    expect(normalizeWhatsappE164("13991002233")).toEqual({ normalized: "5513991002233" });
    expect(normalizeWhatsappE164("(13) 99100-2233")).toEqual({ normalized: "5513991002233" });
    expect(normalizeWhatsappE164("+55 13 99100-2233")).toEqual({ normalized: "5513991002233" });
    expect(normalizeWhatsappE164("013991002233")).toEqual({ normalized: "5513991002233" });
    expect(normalizeWhatsappE164("991002233").normalized).toBeNull(); // sem DDD (< 10 dígitos)
  });

  it("faz parse de CSV com delimitador ';' e isola linhas inválidas sem bloquear o lote válido", () => {
    const csv = [
      "empreendimento_slug;unidade_identificacao;razao_ou_fantasia;nome_responsavel;email;whatsapp;perfil;autorizado_chamados;documento_cpf_cnpj",
      "praiamar-shopping;Loja 204;Café Praiamar;Mariana Souza;MARIANA@CAFE.COM.BR;(13) 99100-2233;responsavel_principal;true;12.345.678/0001-90",
      "praiamarcorporate;Sala 1102;Silva Adv;Carlos Silva;email-invalido;13988776655;proprietario_sala;true;",
      "brisamar;Quiosque 12;Doce Mar;Ana Costa;ana@docemar.com;99112233;lojista;true;",
      "unidade-inexistente;Loja 1;Teste;João;joao@teste.com;13999887766;lojista;true;",
      "praiamarcorporate;Sala 805;Tech Corp;Beatriz Lima;  Bia@TechCorp.io ;13998877665;gerente;false;111.222.333-44",
    ].join("\n");

    const preview = parseAuthorizedContactsCsv(csv, SAMPLE_EMPS);

    expect(preview.delimiter).toBe(";");
    expect(preview.totalRows).toBe(5);
    expect(preview.validRows).toHaveLength(2);
    expect(preview.errorRows).toHaveLength(3);

    // Linha 1 válida (alias praiamar-shopping -> emp-praiamar)
    expect(preview.validRows[0]).toMatchObject({
      empreendimento_id: "emp-praiamar",
      email: "mariana@cafe.com.br",
      whatsapp: "5513991002233",
      perfil: "responsavel_principal",
      autorizado_chamados: true,
    });

    // Linha 5 válida
    expect(preview.validRows[1]).toMatchObject({
      empreendimento_id: "emp-corporate",
      email: "bia@techcorp.io",
      whatsapp: "5513998877665",
      perfil: "gerente",
      autorizado_chamados: false,
    });

    // Erros isolados por linha
    expect(preview.errorRows[0].errors.join(" ")).toContain("E-mail inválido");
    expect(preview.errorRows[1].errors.join(" ")).toContain("WhatsApp inválido");
    expect(preview.errorRows[2].errors.join(" ")).toContain("Empreendimento desconhecido");
  });

  it("faz parse de CSV com delimitador ',' e campos entre aspas", () => {
    const csv = [
      "empreendimento_slug,unidade_identificacao,razao_ou_fantasia,nome_responsavel,email,whatsapp,perfil,autorizado_chamados,documento_cpf_cnpj",
      'brisamar,"Loja 10, Piso L1","Moda & Estilo, Ltda",Fernanda Dias,FERNANDA@MODA.COM,13997766554,lojista,sim,12345678000199',
    ].join("\n");

    const preview = parseAuthorizedContactsCsv(csv, SAMPLE_EMPS);

    expect(preview.delimiter).toBe(",");
    expect(preview.validRows).toHaveLength(1);
    expect(preview.errorRows).toHaveLength(0);
    expect(preview.validRows[0]).toMatchObject({
      empreendimento_id: "emp-brisamar",
      unidade_identificacao: "Loja 10, Piso L1",
      razao_ou_fantasia: "Moda & Estilo, Ltda",
      email: "fernanda@moda.com",
      whatsapp: "5513997766554",
      autorizado_chamados: true,
    });
  });
});

describe("Recurrence Dashboard — Economia de Atendimento & SLA", () => {
  it("calcula Economia de Atendimento com valores padrão e recalcula imediatamente ao alterar custo_hora", () => {
    const counts = {
      sac_visitante: 60, // 60 * 4 min = 4h * R$25 = R$100
      comercial_vendas: 15, // 15 * 8 min = 2h * R$45 = R$90
      manutencao_operacoes: 20, // 20 * 6 min = 2h * R$35 = R$70
    };

    const baseline = calculateEconomiaAtendimento(counts, []);
    expect(baseline.totalAtendimentosIa).toBe(95);
    expect(baseline.horasPoupadas).toBe(8);
    expect(baseline.valorEconomizadoBrl).toBe(260);

    // Altera custo_hora de SAC de R$25 -> R$50 e Comercial de R$45 -> R$90
    const updatedCosts: CostConfigItem[] = [
      {
        empreendimento_id: "emp-praiamar",
        cargo: "Atendente SAC / Visitante",
        tipo_atendimento: "sac_visitante",
        custo_hora: 50,
        minutos_poupados: 4,
        ativo: true,
      },
      {
        empreendimento_id: "emp-praiamar",
        cargo: "Analista Comercial / Vendas",
        tipo_atendimento: "comercial_vendas",
        custo_hora: 90,
        minutos_poupados: 8,
        ativo: true,
      },
      {
        empreendimento_id: "emp-praiamar",
        cargo: "Assistente de Manutenção / Operações",
        tipo_atendimento: "manutencao_operacoes",
        custo_hora: 35,
        minutos_poupados: 6,
        ativo: true,
      },
    ];

    const recalculated = calculateEconomiaAtendimento(counts, updatedCosts);
    // 4h * 50 (200) + 2h * 90 (180) + 2h * 35 (70) = R$450
    expect(recalculated.horasPoupadas).toBe(8);
    expect(recalculated.valorEconomizadoBrl).toBe(450);
    expect(recalculated.valorEconomizadoBrl).toBeGreaterThan(baseline.valorEconomizadoBrl);
  });

  it("calcula % de chamados dentro do SLA e resolve janelas de período corretamente", () => {
    const slaPct = calculateTicketsWithinSlaPercent([
      {
        created_at: "2026-12-10T10:00:00.000Z",
        resolved_at: "2026-12-10T11:30:00.000Z",
        prazo_sla_horas: 2,
      }, // dentro (1.5h <= 2h)
      {
        created_at: "2026-12-10T10:00:00.000Z",
        resolved_at: "2026-12-10T14:00:00.000Z",
        prazo_sla_horas: 2,
      }, // fora (4h > 2h)
      {
        created_at: "2026-12-10T10:00:00.000Z",
        resolved_at: "2026-12-10T10:20:00.000Z",
        prazo_sla_horas: 0.5,
      }, // dentro (0.33h <= 0.5h)
      {
        created_at: "2026-12-10T10:00:00.000Z",
        sla_breached: true,
        prazo_sla_horas: 24,
      }, // fora (breached)
    ]);
    expect(slaPct).toBe(50);

    const refNow = new Date("2026-12-15T12:00:00.000Z");
    const prevMonth = resolveDashboardDateRange("mes_anterior", null, null, refNow);
    expect(prevMonth.startDate).toBe("2026-11-01");
    expect(prevMonth.endDate).toBe("2026-11-30");

    const custom = resolveDashboardDateRange("personalizado", "2026-12-01", "2026-12-10", refNow);
    expect(custom.startDate).toBe("2026-12-01");
    expect(custom.endDate).toBe("2026-12-10");
  });
});
