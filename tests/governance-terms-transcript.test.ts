import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import {
  DEFAULT_EMAIL_LEGAL_FOOTER,
  DEFAULT_TERMS_CONTENT,
  DEFAULT_TERMS_TITLE,
  DEFAULT_TERMS_VERSION,
  buildTranscriptEmailHtmlAndText,
  getChannelGovernance,
  resolveChannelGovernanceFromRows,
  toPublicWebchatGovernance,
  type WorkspaceChannelGovernanceRow,
} from "../src/lib/governance/terms";

describe("Governance Terms & Legal Defaults (LGPD)", () => {
  it("exposes rich Brazilian LGPD legal clauses in DEFAULT_TERMS_CONTENT", () => {
    expect(DEFAULT_TERMS_TITLE).toBe(
      "Termos de Privacidade, Uso de IA e Isenção de Responsabilidade",
    );
    expect(DEFAULT_TERMS_VERSION).toBe("1.0");
    // (a) autonomous AI agent capable of errors/imprecisions
    expect(DEFAULT_TERMS_CONTENT).toMatch(/Inteligência Artificial/i);
    expect(DEFAULT_TERMS_CONTENT).toMatch(/erros|imprecisões/i);
    // (b) no legal validity / binding offer / sale / contract / reservation / promise
    expect(DEFAULT_TERMS_CONTENT).toMatch(/validade jurídica/i);
    expect(DEFAULT_TERMS_CONTENT).toMatch(/venda/i);
    expect(DEFAULT_TERMS_CONTENT).toMatch(/contrato/i);
    expect(DEFAULT_TERMS_CONTENT).toMatch(/reserva/i);
    expect(DEFAULT_TERMS_CONTENT).toMatch(/promessa/i);
    // (c) validation by authorized human specialist
    expect(DEFAULT_TERMS_CONTENT).toMatch(/especialista humano autorizado/i);
    // (d) voluntary data provision & LGPD consent
    expect(DEFAULT_TERMS_CONTENT).toMatch(/livre.*voluntária/i);
    expect(DEFAULT_TERMS_CONTENT).toMatch(/13\.709\/2018/);
    expect(DEFAULT_TERMS_CONTENT).toMatch(/LGPD/i);
  });

  it("exposes mandatory legal disclaimer clauses in DEFAULT_EMAIL_LEGAL_FOOTER", () => {
    // (a) requested by the user/lead themselves
    expect(DEFAULT_EMAIL_LEGAL_FOOTER).toMatch(/solicitação expressa do próprio usuário\/lead/i);
    // (b) personal data provided freely and voluntarily + accepted terms
    expect(DEFAULT_EMAIL_LEGAL_FOOTER).toMatch(/livre e voluntária/i);
    expect(DEFAULT_EMAIL_LEGAL_FOOTER).toMatch(/Termos de Privacidade/i);
    // (c) no commitment, sale, offer, or promise
    expect(DEFAULT_EMAIL_LEGAL_FOOTER).toMatch(/compromisso/i);
    expect(DEFAULT_EMAIL_LEGAL_FOOTER).toMatch(/venda/i);
    expect(DEFAULT_EMAIL_LEGAL_FOOTER).toMatch(/oferta/i);
    expect(DEFAULT_EMAIL_LEGAL_FOOTER).toMatch(/promessa/i);
    // (d) subject to errors, valid only after human specialist approval, liability exemption
    expect(DEFAULT_EMAIL_LEGAL_FOOTER).toMatch(/erros e imprecisões/i);
    expect(DEFAULT_EMAIL_LEGAL_FOOTER).toMatch(/especialista humano autorizado/i);
    expect(DEFAULT_EMAIL_LEGAL_FOOTER).toMatch(/isentos de responsabilidade/i);
  });
});

describe("buildTranscriptEmailHtmlAndText", () => {
  it("renders full conversation with America/Sao_Paulo DD/MM/AAAA HH:mm timestamps, escaped HTML, and legal footer", () => {
    const result = buildTranscriptEmailHtmlAndText({
      companyName: "Empresa Exemplo",
      leadName: "Maria <Silva>",
      leadEmail: "maria@exemplo.com",
      acceptedAt: "2026-03-15T15:30:00.000Z", // 12:30 BRT
      termsVersion: "2.1",
      legalFooter: DEFAULT_EMAIL_LEGAL_FOOTER,
      messages: [
        {
          role: "user",
          text: "Olá, quero saber sobre <planos> & preços.",
          createdAt: "2026-03-15T15:31:00.000Z", // 12:31 BRT
        },
        {
          role: "assistant",
          text: "Claro! Posso apresentar as opções.\nUm especialista confirmará os valores.",
          createdAt: "2026-03-15T15:32:00.000Z", // 12:32 BRT
        },
      ],
    });

    // Timestamps in America/Sao_Paulo (UTC-3)
    expect(result.text).toContain("[15/03/2026 12:31] Maria <Silva>:");
    expect(result.text).toContain("[15/03/2026 12:32] Atendimento IA — Empresa Exemplo:");
    expect(result.text).toContain("Aceite dos Termos (v2.1): 15/03/2026 12:30");
    expect(result.text).toContain("AVISO JURÍDICO E ISENÇÃO DE RESPONSABILIDADE");
    expect(result.text.trim().endsWith(DEFAULT_EMAIL_LEGAL_FOOTER)).toBe(true);

    // HTML escaping + formatting + footer
    expect(result.html).toContain("Maria &lt;Silva&gt;");
    expect(result.html).not.toContain("Maria <Silva>");
    expect(result.html).toContain("&lt;planos&gt; &amp; preços.");
    expect(result.html).toContain("15/03/2026 12:31");
    expect(result.html).toContain("15/03/2026 12:32");
    expect(result.html).toContain("Aceito em 15/03/2026 12:30");
    expect(result.html).toContain("Um especialista confirmará os valores.");
    expect(result.html).toContain("<br/>");
    expect(result.html).toContain("AVISO JURÍDICO E ISENÇÃO DE RESPONSABILIDADE");
  });
});

describe("Channel Governance Fallback Resolution", () => {
  const wsId = "00000000-0000-0000-0000-000000000001";

  const makeRow = (
    channel: WorkspaceChannelGovernanceRow["channel"],
    overrides: Partial<WorkspaceChannelGovernanceRow> = {},
  ): WorkspaceChannelGovernanceRow => ({
    workspace_id: wsId,
    channel,
    require_terms_acceptance: true,
    show_terms_link: true,
    allow_email_transcript: true,
    terms_version: "1.0",
    terms_title: `Título ${channel}`,
    terms_content: `Conteúdo ${channel}`,
    email_legal_footer: `Rodapé ${channel}`,
    updated_at: "2026-03-15T12:00:00.000Z",
    updated_by: null,
    ...overrides,
  });

  it("falls back to built-in defaults when no rows exist", async () => {
    const cfg = await getChannelGovernance(wsId, "webchat", {
      loadRows: async () => [],
    });
    expect(cfg.is_custom).toBe(false);
    expect(cfg.resolved_from).toBe("builtin");
    expect(cfg.terms_title).toBe(DEFAULT_TERMS_TITLE);
    expect(cfg.terms_content).toBe(DEFAULT_TERMS_CONTENT);
    expect(cfg.email_legal_footer).toBe(DEFAULT_EMAIL_LEGAL_FOOTER);

    const pub = toPublicWebchatGovernance(cfg);
    expect(pub).toEqual({
      requireTermsAcceptance: true,
      showTermsLink: true,
      allowEmailTranscript: true,
      termsVersion: DEFAULT_TERMS_VERSION,
      termsTitle: DEFAULT_TERMS_TITLE,
      termsContent: DEFAULT_TERMS_CONTENT,
    });
  });

  it("falls back from 'webchat' to 'default' when only 'default' is configured", () => {
    const defaultRow = makeRow("default", {
      terms_version: "2.0",
      allow_email_transcript: false,
    });
    const cfg = resolveChannelGovernanceFromRows([defaultRow], "webchat", wsId);
    expect(cfg.channel).toBe("webchat");
    expect(cfg.is_custom).toBe(false);
    expect(cfg.resolved_from).toBe("default");
    expect(cfg.terms_version).toBe("2.0");
    expect(cfg.allow_email_transcript).toBe(false);
    expect(cfg.terms_title).toBe("Título default");
  });

  it("prefers exact channel row over 'default' row", () => {
    const rows = [
      makeRow("default", { terms_version: "2.0", require_terms_acceptance: false }),
      makeRow("webchat", { terms_version: "3.5", require_terms_acceptance: true }),
    ];
    const cfg = resolveChannelGovernanceFromRows(rows, "webchat", wsId);
    expect(cfg.channel).toBe("webchat");
    expect(cfg.is_custom).toBe(true);
    expect(cfg.resolved_from).toBe("webchat");
    expect(cfg.terms_version).toBe("3.5");
    expect(cfg.require_terms_acceptance).toBe(true);
    expect(cfg.terms_title).toBe("Título webchat");
  });
});
