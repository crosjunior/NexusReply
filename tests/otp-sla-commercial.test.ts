import { describe, expect, it } from "vitest";
import {
  OTP_INPUT_REGEX,
  OTP_MAX_ATTEMPTS,
  OTP_RATE_LIMIT_MAX,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TRUST_WEBCHAT_MS,
  OTP_TRUST_WHATSAPP_MS,
  OTP_TTL_MS,
  buildAntiEnumerationOtpMessage,
  buildAuthenticatedMenuMessage,
  buildOtpBlockedMessage,
  buildOtpExpiredMessage,
  buildOtpRevokedMessage,
  buildOtpUniqueSignature,
  buildOtpWhatsappDispatchMessage,
  buildOtpWrongCodeMessage,
  extractOtpCodeFromText,
  generateOtpCode,
  getTrustDurationMs,
  hashOtpCode,
  isContactSessionTrusted,
  isCooldownActive,
  isOtpExpired,
  isValidOtpFormat,
  maskPhoneLast4,
  verifyOtpHashMatch,
} from "../src/lib/security/otp-core";
import {
  detectSlaRuleForTicket,
  formatTicketConfirmationCopy,
  matchSlaRuleFromList,
  slaPrioridadeToTicketPriority,
  type SlaRegraRow,
} from "../src/lib/crm/sla-regras";
import {
  buildCommercialLeadPromptContext,
  extractLeadCodeFromText,
  generateLeadCode,
} from "../src/lib/crm/commercial-leads";

describe("OTP Core — formato, regex, cooldown, tentativas, TTL e copy 5A-5D", () => {
  it("gera códigos no formato 6 dígitos + 2 letras maiúsculas sem O, I ou L", () => {
    for (let i = 0; i < 60; i++) {
      const code = generateOtpCode();
      expect(code).toMatch(/^[0-9]{6}[ABCDEFGHJKMNPQRSTUVWXYZ]{2}$/);
      expect(code).not.toMatch(/[OIL]/);
      expect(isValidOtpFormat(code)).toBe(true);
    }
  });

  it("extrai código OTP deterministicamente de frases via OTP_INPUT_REGEX e rejeita letras O/I/L", () => {
    expect(OTP_INPUT_REGEX.test("Meu código é 482915KP, pode validar?")).toBe(true);
    expect(extractOtpCodeFromText("Oi, o código que chegou foi 482915kp!")).toBe("482915KP");
    expect(extractOtpCodeFromText("482915KP")).toBe("482915KP");
    // Letras ambíguas O, I, L são rejeitadas pela validação de formato
    expect(extractOtpCodeFromText("482915OL")).toBeNull();
    expect(extractOtpCodeFromText("482915AI")).toBeNull();
    expect(extractOtpCodeFromText("Olá, quero saber o horário do shopping")).toBeNull();
  });

  it("valida hash SHA-256 salted e assinatura única sem salvar código em texto puro", () => {
    const code = "482915KP";
    const hash = hashOtpCode(code, "ws-1", "contato-1", "secret-key");
    const sig1 = buildOtpUniqueSignature(code, "emp-1", "contato-1", "secret-key");
    const sig2 = buildOtpUniqueSignature(code, "emp-2", "contato-1", "secret-key");

    expect(hash).toHaveLength(64);
    expect(hash).not.toContain(code);
    expect(verifyOtpHashMatch("482915kp", hash, "ws-1", "contato-1", "secret-key")).toBe(true);
    expect(verifyOtpHashMatch("999999KP", hash, "ws-1", "contato-1", "secret-key")).toBe(false);
    expect(sig1).toHaveLength(64);
    expect(sig1).not.toBe(sig2);
  });

  it("aplica cooldown de 60s, TTL de 10 minutos, max 3 tentativas e TTL de sessão (+7d WA / +24h Webchat)", () => {
    const now = Date.parse("2026-12-18T12:00:00.000Z");
    expect(OTP_TTL_MS).toBe(10 * 60 * 1000);
    expect(OTP_MAX_ATTEMPTS).toBe(3);
    expect(OTP_RATE_LIMIT_MAX).toBe(3);
    expect(OTP_RESEND_COOLDOWN_MS).toBe(60 * 1000);

    // Cooldown ativo há 20s -> restam 40s
    const cdActive = isCooldownActive(new Date(now - 20_000).toISOString(), now);
    expect(cdActive.active).toBe(true);
    expect(cdActive.remainingSec).toBe(40);

    // Cooldown expirado há 65s
    const cdDone = isCooldownActive(new Date(now - 65_000).toISOString(), now);
    expect(cdDone.active).toBe(false);
    expect(cdDone.remainingSec).toBe(0);

    // TTL 10 min
    expect(isOtpExpired(new Date(now + 5 * 60_000).toISOString(), now)).toBe(false);
    expect(isOtpExpired(new Date(now - 1_000).toISOString(), now)).toBe(true);

    // Trust duration por canal
    expect(getTrustDurationMs("whatsapp")).toBe(OTP_TRUST_WHATSAPP_MS);
    expect(getTrustDurationMs("webchat")).toBe(OTP_TRUST_WEBCHAT_MS);

    // Sessão confiável vs revogada
    const future = new Date(Date.now() + 3600_000).toISOString();
    expect(isContactSessionTrusted({ sessao_confiavel_ate: future, autorizado_chamados: true })).toBe(true);
    expect(isContactSessionTrusted({ sessao_confiavel_ate: future, revogado_em: new Date(Date.now() + 7200_000).toISOString() })).toBe(false);
    expect(isContactSessionTrusted({ sessao_confiavel_ate: future, autorizado_chamados: false })).toBe(false);
  });

  it("gera copys oficiais das Seções 5A, 5B, 5C e 5D (WhatsApp numerado e Webchat chips)", () => {
    expect(maskPhoneLast4("5513999991234")).toBe("***-1234");
    expect(buildAntiEnumerationOtpMessage("***-1234")).toContain("Se este e-mail estiver autorizado");
    expect(buildOtpWhatsappDispatchMessage({ code: "482915KP", empreendimentoNome: "Praiamar Shopping", provider: "meta" })).toContain("482915KP");
    expect(buildOtpWhatsappDispatchMessage({ code: "482915KP", empreendimentoNome: "Praiamar Shopping", provider: "evolution" })).toContain("482915KP");
    expect(buildOtpWrongCodeMessage(2)).toContain("2");
    expect(buildOtpBlockedMessage()).toContain("bloqueado");
    expect(buildOtpExpiredMessage()).toContain("expirou");
    expect(buildOtpRevokedMessage()).toContain("revogado");

    const waMenu = buildAuthenticatedMenuMessage({
      channel: "whatsapp",
      nome: "Carlos Silva",
      unidade: "Loja 204",
      empreendimentoNome: "Praiamar Shopping",
    });
    expect(waMenu).toContain("1. Abrir novo chamado");
    expect(waMenu).toContain("2. Meus chamados");
    expect(waMenu).toContain("3. Promoções e avisos");

    const webMenu = buildAuthenticatedMenuMessage({
      channel: "webchat",
      nome: "Carlos Silva",
      unidade: "Loja 204",
      empreendimentoNome: "Praiamar Shopping",
    });
    expect(webMenu).toContain("Abrir novo chamado · Meus chamados · Promoções e avisos");
  });
});

describe("SLA Dinâmico (`sla_regras`) e Seção 5E", () => {
  const sampleRules: SlaRegraRow[] = [
    {
      id: "r-emergencia",
      empreendimento_id: "emp-1",
      categoria: "Emergência / Segurança / Incêndio",
      palavras_chave: ["incêndio", "fumaça", "gás", "curto-circuito"],
      prioridade: "critica",
      prazo_texto: "atendimento imediato (até 30 minutos)",
      prazo_horas_sla: 0.5,
      regime_atendimento: "24h",
      ativo: true,
    },
    {
      id: "r-hidraulica",
      empreendimento_id: "emp-1",
      categoria: "Hidráulica / Vazamentos",
      palavras_chave: ["vazamento", "água", "cano", "goteira"],
      prioridade: "alta",
      prazo_texto: "até 2 horas",
      prazo_horas_sla: 2,
      regime_atendimento: "horario_comercial",
      ativo: true,
    },
    {
      id: "r-ar",
      empreendimento_id: "emp-1",
      categoria: "Ar-Condicionado / Climatização",
      palavras_chave: ["ar-condicionado", "climatização", "fancoil"],
      prioridade: "media",
      prazo_texto: "até 4 horas",
      prazo_horas_sla: 4,
      regime_atendimento: "horario_comercial",
      ativo: true,
    },
  ];

  it("identifica regra de SLA sem acento/case-insensitive e prioriza severidade maior", () => {
    const res1 = matchSlaRuleFromList(sampleRules, "Tem um VAZAMENTO de agua no banheiro da loja");
    expect(res1.matched).toBe(true);
    expect(res1.categoria).toBe("Hidráulica / Vazamentos");
    expect(res1.prioridade).toBe("alta");
    expect(res1.prazoTexto).toBe("até 2 horas");
    expect(res1.prazoHorasSla).toBe(2);
    expect(slaPrioridadeToTicketPriority(res1.prioridade)).toBe("P2");

    // Quando há vazamento + fumaça/curto-circuito, crítica prevalece
    const res2 = matchSlaRuleFromList(sampleRules, "Vazamento perto do quadro causando fumaca");
    expect(res2.matched).toBe(true);
    expect(res2.categoria).toBe("Emergência / Segurança / Incêndio");
    expect(res2.prioridade).toBe("critica");
    expect(slaPrioridadeToTicketPriority(res2.prioridade)).toBe("P1");
  });

  it("retorna fallback seguro de 24 horas quando não há match ou empreendimentoId ausente", async () => {
    const noMatch = matchSlaRuleFromList(sampleRules, "Preciso trocar a placa de identificação da vitrine");
    expect(noMatch.matched).toBe(false);
    expect(noMatch.regra).toBeNull();
    expect(noMatch.categoria).toBe("Geral");
    expect(noMatch.prioridade).toBe("media");
    expect(noMatch.prazoTexto).toBe("até 24 horas");
    expect(noMatch.prazoHorasSla).toBe(24);

    const emptyEmp = await detectSlaRuleForTicket(null, "qualquer texto");
    expect(emptyEmp.matched).toBe(false);
    expect(emptyEmp.prazoHorasSla).toBe(24);
  });

  it("formata confirmação de chamado (Seção 5E) para SLA identificado e fallback 24h", () => {
    const matchedCopy = formatTicketConfirmationCopy({
      ticketNumber: 1042,
      categoria: "Hidráulica / Vazamentos",
      slaMatched: true,
      prazoTexto: "até 2 horas",
      prioridade: "alta",
      empreendimentoNome: "Praiamar Shopping",
      unidadeIdentificacao: "Loja 204",
      attachedMediaCount: 2,
    });
    expect(matchedCopy).toContain("#1042");
    expect(matchedCopy).toContain("Hidráulica / Vazamentos");
    expect(matchedCopy).toContain("até 2 horas");
    expect(matchedCopy).toContain("2 arquivo(s)");

    const fallbackCopy = formatTicketConfirmationCopy({
      ticketNumber: 1043,
      categoria: "Geral",
      slaMatched: false,
      prazoTexto: "até 24 horas",
    });
    expect(fallbackCopy).toContain("#1043");
    expect(fallbackCopy).toContain("até 24 horas");
  });
});

describe("Interceptor Comercial `#LD-XXXX`", () => {
  it("gera códigos LD-XXXX sem O, I ou L", () => {
    for (let i = 0; i < 40; i++) {
      const code = generateLeadCode();
      expect(code).toMatch(/^LD-[0-9ABCDEFGHJKMNPQRSTUVWXYZ]{4}$/);
      expect(code.slice(3)).not.toMatch(/[OIL]/);
    }
  });

  it("extrai código #LD-XXXX ou LD-XXXX de mensagens do WhatsApp", () => {
    expect(extractLeadCodeFromText("Olá! Vim pelo site com o código #LD-9K2P para locação.")).toBe("LD-9K2P");
    expect(extractLeadCodeFromText("codigo ld-ab1234")).toBe("LD-AB1234");
    expect(extractLeadCodeFromText("Oi, quero alugar uma sala")).toBeNull();
  });

  it("monta contexto estruturado do lead para o prompt comercial", () => {
    const ctx = buildCommercialLeadPromptContext({
      id: "lead-1",
      workspaceId: "ws-1",
      empreendimentoId: "emp-corp",
      empreendimentoNome: "Praiamar Corporate",
      leadCodigo: "LD-9K2P",
      nome: "Mariana Costa",
      email: "mariana@empresa.com.br",
      telefone: "5513999990000",
      empresa: "Costa Tech",
      interesse: "Sala 120m²",
      origem: "lp",
      contactId: null,
      conversationId: null,
      dealId: null,
    });
    expect(ctx).toContain("#LD-9K2P");
    expect(ctx).toContain("Mariana Costa");
    expect(ctx).toContain("Praiamar Corporate");
    expect(ctx).toContain("agendar_reuniao_comercial");
  });
});
