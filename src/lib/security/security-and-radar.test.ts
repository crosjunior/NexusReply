import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  buildAntiEnumerationOtpMessage,
  generateOtpCode,
  hashOtpCode,
  isContactSessionTrusted,
  isValidOtpFormat,
  maskPhoneLast4,
  verifyOtpHashMatch,
} from "./otp-core";
import {
  formatIsolatedTicketsReply,
  isMyTicketsLookupIntent,
} from "./ticket-isolation";
import {
  buildDeterministicImprovementSuggestion,
  extractMissingItemFromQuestion,
  isUnansweredAgentReply,
  normalizeDemandQuestion,
} from "./demand-radar";

describe("Security OTP & Anti-Enumeration", () => {
  it("gera código com 6 dígitos + 2 letras maiúsculas sem O, I, L", () => {
    for (let i = 0; i < 40; i++) {
      const code = generateOtpCode();
      expect(code).toMatch(/^[0-9]{6}[ABCDEFGHJKMNPQRSTUVWXYZ]{2}$/);
      expect(code).not.toMatch(/[OIL]/);
      expect(isValidOtpFormat(code)).toBe(true);
    }
    expect(isValidOtpFormat("123456OI")).toBe(false);
    expect(isValidOtpFormat("12345AB")).toBe(false);
  });

  it("valida hash HMAC-SHA256 com timingSafeEqual sem guardar texto puro", () => {
    const secret = "test-secret-key";
    const code = "482915KP";
    const hash = hashOtpCode(code, "ws-1", "contact-1", secret);

    expect(hash).not.toContain(code);
    expect(hash).toHaveLength(64);
    expect(verifyOtpHashMatch("482915kp", hash, "ws-1", "contact-1", secret)).toBe(true);
    expect(verifyOtpHashMatch("482915KP", hash, "ws-2", "contact-1", secret)).toBe(false);
    expect(verifyOtpHashMatch("000000KP", hash, "ws-1", "contact-1", secret)).toBe(false);
  });

  it("mascara telefone com apenas os 4 últimos dígitos e nunca revela se e-mail existe", () => {
    expect(maskPhoneLast4("5513991234567")).toBe("***-4567");
    expect(maskPhoneLast4(null)).toBe("***-****");

    const msg = buildAntiEnumerationOtpMessage("***-4567");
    expect(msg).toContain("Se este e-mail estiver autorizado");
    expect(msg).toContain("***-4567");
    expect(msg).toContain("SOLICITAR LIBERAÇÃO");
    expect(msg.toLowerCase()).not.toContain("não existe");
    expect(msg.toLowerCase()).not.toContain("não cadastrado");
  });

  it("derruba sessão confiável imediatamente após revogação", () => {
    const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const pastRevoke = new Date(Date.now() - 5000).toISOString();
    const newerRevoke = new Date(Date.now() + 120 * 60 * 1000).toISOString();

    expect(isContactSessionTrusted({ wa_trusted_until: future, wa_revoked_at: null })).toBe(true);
    expect(isContactSessionTrusted({ wa_trusted_until: null, wa_revoked_at: pastRevoke })).toBe(false);
    // Revogação posterior ao trusted_until continua bloqueando
    expect(isContactSessionTrusted({ wa_trusted_until: future, wa_revoked_at: newerRevoke })).toBe(false);
    // Nova confiança emitida após revogação volta a valer
    expect(isContactSessionTrusted({ wa_trusted_until: future, wa_revoked_at: pastRevoke })).toBe(true);
  });
});

describe("Isolamento de Chamados (Anti Prompt Injection)", () => {
  it("detecta intenção de consulta de chamados próprios", () => {
    expect(isMyTicketsLookupIntent("Quais são meus chamados?")).toBe(true);
    expect(isMyTicketsLookupIntent("ver meus chamados abertos")).toBe(true);
    expect(isMyTicketsLookupIntent("Qual o horário do shopping?")).toBe(false);
  });

  it("formata apenas chamados do solicitante retornado pelo backend", () => {
    const emptyMsg = formatIsolatedTicketsReply([]);
    expect(emptyMsg).toContain("Não encontrei nenhum chamado");

    const listMsg = formatIsolatedTicketsReply([
      {
        id: "t1",
        number: 1042,
        subject: "Vazamento no teto da loja 12",
        status: "in_progress",
        priority: "P1",
        urgency: "critical",
        created_at: "2026-12-17T10:00:00.000Z",
      },
    ]);
    expect(listMsg).toContain("#1042");
    expect(listMsg).toContain("Vazamento no teto da loja 12");
  });
});

describe("Radar de Melhorias", () => {
  it("normaliza perguntas equivalentes para agrupamento", () => {
    expect(normalizeDemandQuestion("Tem loja da Apple aí?")).toBe("tem loja da apple ai");
    expect(normalizeDemandQuestion("  TEM loja da Apple ai!! ")).toBe("tem loja da apple ai");
  });

  it("identifica respostas de ausência de informação na base", () => {
    expect(isUnansweredAgentReply("Não encontrei essa loja na minha base no momento.")).toBe(true);
    expect(isUnansweredAgentReply("Não tenho essa informação disponível na base.")).toBe(true);
    expect(isUnansweredAgentReply("A loja Renner fica no 1º piso.")).toBe(false);
  });

  it("extrai o item não encontrado a partir da pergunta do visitante", () => {
    expect(extractMissingItemFromQuestion("Tem loja da Satelite aí?")).toBe("Satelite");
    expect(extractMissingItemFromQuestion("Satelite")).toBe("Satelite");
    expect(extractMissingItemFromQuestion("Qual o horário do estacionamento?")).toBe(
      "estacionamento",
    );
  });

  it("gera sugestão determinística de melhoria para perguntas sem resposta", () => {
    const suggestion = buildDeterministicImprovementSuggestion({
      question: "Satelite",
      missingItem: "Satelite",
      intent: "institucional_faq",
      channel: "site",
    });
    expect(suggestion).toContain("Satelite");
    expect(suggestion.length).toBeGreaterThan(30);
  });
});
