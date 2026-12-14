import { describe, expect, it } from "vitest";
import { generateProposalPdfBytes } from "./proposals-pdf";
import {
  buildProposalStoragePath,
  calculateProposalTotals,
  formatBrl,
  formatProposalNumber,
  isStoragePathOwnedByWorkspace,
  nextProposalNumber,
  nextProposalVersion,
  parseProposalSequence,
  renderProposalTemplate,
  resolveTargetStageForProposalStatus,
  sanitizePdfText,
} from "./proposals";

describe("proposals — numeração, versionamento, cálculo e PDF", () => {
  it("formata e incrementa numeração anual sequencial (PROP-YYYY-NNNN)", () => {
    expect(formatProposalNumber(1, 2026)).toBe("PROP-2026-0001");
    expect(formatProposalNumber(42, 2026)).toBe("PROP-2026-0042");
    expect(parseProposalSequence("PROP-2026-0009", 2026)).toBe(9);
    expect(parseProposalSequence("PROP-2025-0099", 2026)).toBe(0);
    expect(nextProposalNumber([], 2026)).toBe("PROP-2026-0001");
    expect(nextProposalNumber(["PROP-2026-0001", "PROP-2026-0004", "PROP-2025-0099"], 2026)).toBe(
      "PROP-2026-0005",
    );
  });

  it("incrementa versão corretamente para um mesmo número de proposta", () => {
    expect(nextProposalVersion([])).toBe(1);
    expect(nextProposalVersion([1])).toBe(2);
    expect(nextProposalVersion([1, 2, 3])).toBe(4);
    expect(nextProposalVersion([null, undefined, 2])).toBe(3);
  });

  it("calcula totais pontual e recorrente com 2 itens do catálogo", () => {
    const totals = calculateProposalTotals([
      {
        product_id: "prod-1",
        name: "Unidade Comercial 101",
        sku: "U-101",
        location: "Piso Térreo",
        quantity: 1,
        unit_price: 25000,
        recurring_price: 4500.5,
        attributes: { "Área (m²)": "65", "Custo de ocupação": "R$ 1.200,00" },
      },
      {
        product_id: "prod-2",
        name: "Quiosque Central 12",
        sku: "Q-012",
        location: "Corredor Principal",
        quantity: 2,
        unit_price: 8000,
        recurring_price: 1800,
        attributes: { "Área (m²)": "12" },
      },
    ]);

    expect(totals.itemsCount).toBe(2);
    expect(totals.totalAmount).toBe(41000);
    expect(totals.recurringAmount).toBe(8100.5);
    expect(totals.normalizedItems[0].subtotal).toBe(25000);
    expect(totals.normalizedItems[1].subtotal).toBe(16000);
    expect(totals.normalizedItems[1].recurring_subtotal).toBe(3600);
    expect(formatBrl(totals.totalAmount)).toBe("R$ 41.000,00");
  });

  it("interpola variáveis de template em pt-BR sem vazar placeholders desconhecidos", () => {
    const rendered = renderProposalTemplate(
      "Olá {{contato}} ({{empresa}}), proposta {{numero}} {{versao}} para {{negocio}}: {{total}} até {{validade}}.",
      {
        contato: "Ana Silva",
        empresa: "Loja Exemplo Ltda",
        negocio: "Locação Espaço 101",
        validade: "30/06/2026",
        total: "R$ 41.000,00",
        numero: "PROP-2026-0001",
        versao: 2,
      },
    );
    expect(rendered).toBe(
      "Olá Ana Silva (Loja Exemplo Ltda), proposta PROP-2026-0001 v2 para Locação Espaço 101: R$ 41.000,00 até 30/06/2026.",
    );
  });

  it("mapeia status da proposta para etapas existentes do funil sem criar etapas novas", () => {
    const stages = [
      { id: "s1", name: "Lead Novo", position: 0, is_won: false, is_lost: false },
      { id: "s2", name: "Proposta Enviada", position: 1, is_won: false, is_lost: false },
      { id: "s3", name: "Negociação", position: 2, is_won: false, is_lost: false },
      { id: "s4", name: "Fechado Ganho", position: 3, is_won: true, is_lost: false },
      { id: "s5", name: "Perdido", position: 4, is_won: false, is_lost: true },
    ];

    expect(resolveTargetStageForProposalStatus(stages, "s1", "sent")?.id).toBe("s2");
    expect(resolveTargetStageForProposalStatus(stages, "s3", "sent")).toBeNull();
    expect(resolveTargetStageForProposalStatus(stages, "s2", "accepted")?.id).toBe("s4");
    expect(resolveTargetStageForProposalStatus(stages, "s2", "rejected")?.id).toBe("s5");
  });

  it("isola caminhos de storage entre ws-a e ws-b", () => {
    const pathA = buildProposalStoragePath("ws-a", "deal-1", "PROP-2026-0001", 1);
    const pathB = buildProposalStoragePath("ws-b", "deal-1", "PROP-2026-0001", 1);

    expect(pathA).toBe("ws-a/deal-1/PROP-2026-0001-v1.pdf");
    expect(isStoragePathOwnedByWorkspace(pathA, "ws-a")).toBe(true);
    expect(isStoragePathOwnedByWorkspace(pathA, "ws-b")).toBe(false);
    expect(isStoragePathOwnedByWorkspace(pathB, "ws-b")).toBe(true);
    expect(isStoragePathOwnedByWorkspace(pathB, "ws-a")).toBe(false);
  });

  it("gera buffer PDF válido (%PDF-) com 2 itens e sanitiza caracteres especiais/emojis", async () => {
    expect(sanitizePdfText("Atenção — Proposta 🚀 “OK”")).toBe('Atenção - Proposta  "OK"');

    const bytes = await generateProposalPdfBytes({
      companyName: "Empresa Exemplo S.A.",
      companyDocument: "CNPJ 00.000.000/0001-00",
      companyContact: "comercial@exemplo.com.br",
      number: "PROP-2026-0001",
      version: 1,
      issueDate: "14/12/2026",
      validityDate: "29/12/2026",
      dealTitle: "Expansão Comercial — 2 Unidades",
      contactName: "João Pereira",
      contactCompany: "Café Modelo",
      contactEmail: "joao@cafemodelo.com.br",
      contactPhone: "+55 11 99999-0000",
      bodyText: "Prezado João,\n\nSegue proposta com dois espaços selecionados 🚀.",
      termsText: "1. Validade de 15 dias.\n2. Sujeito à aprovação cadastral.",
      items: [
        {
          name: "Espaço Comercial A1",
          sku: "A-01",
          location: "Piso 1",
          quantity: 1,
          unit_price: 15000,
          recurring_price: 3200,
          attributes: { Área: "50 m²", Condomínio: "R$ 900,00" },
        },
        {
          name: "Espaço Comercial B2",
          sku: "B-02",
          location: "Piso 2",
          quantity: 1,
          unit_price: 20000,
          recurring_price: 4100,
          attributes: { Área: "75 m²" },
        },
      ],
    });

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.byteLength).toBeGreaterThan(1000);
    const header = Buffer.from(bytes.slice(0, 5)).toString("ascii");
    expect(header).toBe("%PDF-");
  });
});
