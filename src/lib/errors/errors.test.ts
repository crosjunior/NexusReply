import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  admin: vi.fn(),
}));
vi.mock("@/lib/crm/audit", () => ({
  notify: vi.fn(),
}));
vi.mock("@/lib/platform/brand", () => ({
  getPlatformBrandConfig: vi.fn(async () => ({ appName: "NexusCRM", logoUrl: null })),
}));

import { NextRequest, NextResponse } from "next/server";
import {
  buildErrorFingerprint,
  generateErrorProtocol,
  getTechSupportEmail,
  isOpenErrorStatus,
  isValidErrorProtocol,
  normalizeErrorCode,
  normalizeOriginUrl,
  resetSupportEmailDedup,
  sanitizeForensicData,
  sanitizeForLgpd,
  sanitizeLogText,
  shouldDispatchSupportEmail,
  TECH_SUPPORT_DEFAULT_EMAIL,
  type ErrorTicketRow,
} from "./types";
import {
  getTrackedCollectionNames,
  withAuditContext,
  wrapSupabaseWithAuditTracking,
} from "./request-context";
import { buildErrorSupportEmailContent, buildErrorTicketUrl } from "./email";
import { evaluateErrorCenterAccess } from "./service";

describe("Central de Gestão de Erros — helpers puros", () => {
  it("normaliza códigos de erro para o padrão [CODIGO]", () => {
    expect(normalizeErrorCode("milla:c3h3a3t")).toBe("[MILLA:C3H3A3T]");
    expect(normalizeErrorCode("[MILLA:C3H3A3T]")).toBe("[MILLA:C3H3A3T]");
    expect(normalizeErrorCode("  ai : c4r3d2t  ")).toBe("[AI:C4R3D2T]");
    expect(normalizeErrorCode("   ")).toBe("[SYS:E0R0R0]");
  });

  it("normaliza URL de origem removendo query strings e fragmentos", () => {
    expect(normalizeOriginUrl("https://app.nexusia.work/lp/villamar?utm_source=ig#chat")).toBe(
      "https://app.nexusia.work/lp/villamar",
    );
    expect(normalizeOriginUrl("  /app/inbox  ")).toBe("/app/inbox");
    expect(normalizeOriginUrl("")).toBeNull();
  });

  it("gera fingerprint determinística ignorando query params e maiúsculas", () => {
    const a = buildErrorFingerprint({
      workspaceId: "WS-123",
      codigo: "milla:c3h3a3t",
      canal: "WebChat",
      origem: "https://app.nexusia.work/lp/villamar?a=1",
    });
    const b = buildErrorFingerprint({
      workspaceId: "ws-123",
      codigo: "[MILLA:C3H3A3T]",
      canal: "webchat",
      origem: "https://app.nexusia.work/lp/villamar?b=2",
    });
    expect(a).toBe(b);
  });

  it("retorna suporte@nexusia.work como destinatário padrão", () => {
    expect(TECH_SUPPORT_DEFAULT_EMAIL).toBe("suporte@nexusia.work");
    expect(getTechSupportEmail("")).toBe("suporte@nexusia.work");
    expect(getTechSupportEmail(undefined)).toBe("suporte@nexusia.work");
    expect(getTechSupportEmail("tech@empresa.com")).toBe("tech@empresa.com");
  });

  it("classifica corretamente status abertos vs encerrados e gera protocolo", () => {
    expect(isOpenErrorStatus("em_aberto")).toBe(true);
    expect(isOpenErrorStatus("pendente")).toBe(true);
    expect(isOpenErrorStatus("em_andamento")).toBe(true);
    expect(isOpenErrorStatus("concluido")).toBe(false);
    expect(isOpenErrorStatus("cancelado")).toBe(false);
    expect(generateErrorProtocol(new Date("2026-12-17T12:00:00Z"))).toMatch(/^ERR-20261217-[A-Z0-9]{4}$/);
  });
});

describe("Central de Gestão de Erros — e-mail ao suporte", () => {
  const sampleTicket: ErrorTicketRow = {
    id: "11111111-2222-3333-4444-555555555555",
    protocolo: "ERR-20261217-ABCD",
    workspace_id: "ws-villamar",
    workspace_name: "Villamar Shopping",
    codigo: "[MILLA:C3H3A3T]",
    descricao: "Chatbot página Villamar Shopping Indisponível",
    origem: "https://app.nexusia.work/lp/villamar",
    canal: "webchat",
    severidade: "critical",
    status: "em_aberto",
    relatorio: "Cliente tentou enviar mensagem e recebeu erro de indisponibilidade.",
    imagem_url: "https://cdn.nexusia.work/prints/erro-milla.webp",
    fingerprint: "ws-villamar|[MILLA:C3H3A3T]|webchat|https://app.nexusia.work/lp/villamar",
    ocorrencias_count: 3,
    ocorrencia_at: "2026-12-17T15:30:00.000Z",
    ultima_ocorrencia_at: "2026-12-17T15:45:00.000Z",
    reportado_por_user_id: "user-1",
    reportado_por_email: "admin@villamar.com.br",
    suporte_acionado_em: null,
    suporte_acionamentos_count: 0,
    historico_notas: [],
    meta: {},
    created_at: "2026-12-17T15:30:00.000Z",
    updated_at: "2026-12-17T15:45:00.000Z",
  };

  it("gera URL direta para o chamado na plataforma", () => {
    expect(buildErrorTicketUrl(sampleTicket.id, "https://app.nexusia.work/")).toBe(
      "https://app.nexusia.work/app/admin/errors?id=11111111-2222-3333-4444-555555555555",
    );
  });

  it("monta assunto com nome da aplicação, empresa e código, e corpo completo com link", () => {
    const content = buildErrorSupportEmailContent({
      ticket: sampleTicket,
      appName: "NexusCRM",
      triggeredBy: "admin@villamar.com.br",
      extraMessage: "Urgente: campanha no ar hoje.",
      appBaseUrl: "https://app.nexusia.work",
    });

    expect(content.subject).toContain("NexusCRM");
    expect(content.subject).toContain("Villamar Shopping");
    expect(content.subject).toContain("[MILLA:C3H3A3T]");
    expect(content.subject).toContain("ERR-20261217-ABCD");

    expect(content.text).toContain("Chatbot página Villamar Shopping Indisponível");
    expect(content.text).toContain("https://app.nexusia.work/lp/villamar");
    expect(content.text).toContain("ws-villamar");
    expect(content.text).toContain("https://cdn.nexusia.work/prints/erro-milla.webp");
    expect(content.text).toContain(
      "https://app.nexusia.work/app/admin/errors?id=11111111-2222-3333-4444-555555555555",
    );

    expect(content.html).toContain("[MILLA:C3H3A3T]");
    expect(content.html).toContain("Urgente: campanha no ar hoje.");
    expect(content.html).toContain("https://app.nexusia.work/app/admin/errors?id=11111111-2222-3333-4444-555555555555");
  });
});

describe("Central de Gestão de Erros — controle de acesso (RBAC)", () => {
  it("permite Administrador da Plataforma com escopo global", () => {
    const prev = process.env.SUPER_ADMIN_EMAILS;
    process.env.SUPER_ADMIN_EMAILS = "master@nexusia.work";
    try {
      expect(
        evaluateErrorCenterAccess({
          email: "master@nexusia.work",
          isSuperAdmin: true,
          accessProfile: "administrador",
          role: "owner",
        }),
      ).toEqual({ allowed: true, scope: "platform" });
    } finally {
      process.env.SUPER_ADMIN_EMAILS = prev;
    }
  });

  it("permite Administrador da Empresa com escopo restrito à própria empresa", () => {
    expect(
      evaluateErrorCenterAccess({
        email: "admin@empresa.com",
        isSuperAdmin: false,
        isReadOnlyGroupViewer: false,
        accessProfile: "administrador",
        role: "admin",
      }),
    ).toEqual({ allowed: true, scope: "company" });
  });

  it("bloqueia perfis não administrativos, desconhecidos e visualizadores de grupo", () => {
    for (const profile of [
      "atendente",
      "gestor",
      "diretor",
      "supervisor",
      "coordenador",
      "analista",
      "visualizador",
      "perfil_desconhecido",
    ]) {
      expect(
        evaluateErrorCenterAccess({
          email: `${profile}@empresa.com`,
          isSuperAdmin: false,
          isReadOnlyGroupViewer: false,
          accessProfile: profile,
          role: "member",
        }),
      ).toEqual({ allowed: false, scope: "none" });
    }

    expect(
      evaluateErrorCenterAccess({
        email: "admin@holding.com",
        isSuperAdmin: false,
        isReadOnlyGroupViewer: true,
        accessProfile: "administrador",
        role: "admin",
      }),
    ).toEqual({ allowed: false, scope: "none" });
  });
});

describe("Central de Gestão de Erros — Sanitização LGPD, dedup e AsyncLocalStorage", () => {
  it("mascara CPF, JWT, Bearer e chaves conhecidas em strings e objetos", () => {
    const jwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123456";
    const cleaned = sanitizeLogText(
      `CPF 123.456.789-00 | Bearer ${jwt} | chave sb_secret_abcdefghijklmnop | re_1234567890abcdef | sk-1234567890abcdef`,
    );
    expect(cleaned).toContain("***.456.789-**");
    expect(cleaned).not.toContain("123.456.789-00");
    expect(cleaned).not.toContain(jwt);
    expect(cleaned).not.toContain("sb_secret_abcdefghijklmnop");
    expect(cleaned).not.toContain("re_1234567890abcdef");
    expect(cleaned).not.toContain("sk-1234567890abcdef");

    const embeddedCpf = sanitizeLogText("qa_e2e_123.456.789-00@teste.local");
    expect(embeddedCpf).toContain("***.456.789-**");
    expect(embeddedCpf).not.toContain("123.456.789-00");

    const obj = sanitizeForLgpd({
      nome: "Cliente Teste",
      senha_usuario: "abc",
      access_token: "xyz",
      service_role: "priv",
      cartao: "4111",
      nested: { cpf: "123.456.789-00", note: "doc 123.456.789-00" },
    }) as Record<string, unknown>;
    expect(obj).toEqual(sanitizeForensicData(obj));
    expect(obj.senha_usuario).toBe("[REDACTED]");
    expect(obj.access_token).toBe("[REDACTED]");
    expect(obj.service_role).toBe("[REDACTED]");
    expect(obj.cartao).toBe("[REDACTED]");
    expect((obj.nested as Record<string, unknown>).cpf).toBe("[REDACTED]");
    expect((obj.nested as Record<string, unknown>).note).toBe("doc ***.456.789-**");
  });

  it("valida formato de protocolo ERR-* e deduplica alertas contra alert storm", () => {
    expect(isValidErrorProtocol("ERR-20261231-AB12")).toBe(true);
    expect(isValidErrorProtocol("ERR-QA-REAL-123456")).toBe(true);
    expect(isValidErrorProtocol("invalid")).toBe(false);

    resetSupportEmailDedup();
    const src = {
      feature: "deals.create",
      screen: "/app/deals",
      errorCode: "[API:HTTP_500]",
      topFrame: "at saveDeal (src/app/app/deals/actions.ts:22:5)",
    };
    const first = shouldDispatchSupportEmail(src, 60_000);
    const second = shouldDispatchSupportEmail(src, 60_000);
    expect(first.send).toBe(true);
    expect(first.suppressedCount).toBe(0);
    expect(second.send).toBe(false);
    expect(second.fingerprint).toBe(first.fingerprint);
    expect(second.suppressedCount).toBe(1);
  });

  it("rastreia tabelas (.from e .rpc) via AsyncLocalStorage e trata exceção com HTTP 500 amigável", async () => {
    const fakeSupabase = wrapSupabaseWithAuditTracking({
      from: (table: string) => ({ table }),
      rpc: (fn: string) => ({ fn }),
    });

    const req = new NextRequest("http://127.0.0.1:3000/api/test", {
      headers: { "x-request-id": "ERR-CTX-TEST01" },
    });

    let tracked: string[] = [];
    const okRes = await withAuditContext(req, async () => {
      fakeSupabase.from("deals");
      fakeSupabase.from("conversations");
      fakeSupabase.rpc("claim_jobs");
      tracked = getTrackedCollectionNames();
      return NextResponse.json({ ok: true });
    });

    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("x-request-id")).toBe("ERR-CTX-TEST01");
    expect(tracked).toEqual(["deals", "conversations", "rpc:claim_jobs"]);

    const errRes = await withAuditContext(req, async () => {
      throw new Error("PostgrestError: secret sql detail at node_modules/x.js:1");
    });
    expect(errRes.status).toBe(500);
    expect(errRes.headers.get("x-request-id")).toBe("ERR-CTX-TEST01");
    const errBody = (await errRes.json()) as Record<string, unknown>;
    expect(errBody.correlationId).toBe("ERR-CTX-TEST01");
    expect(String(errBody.message)).toMatch(/instabilidade/i);
    expect(String(errBody.message)).not.toMatch(/PostgrestError|node_modules/i);
  });

  it("inclui os 8 itens obrigatórios no e-mail e sanitiza dados em todas as seções", () => {
    const ticket: ErrorTicketRow = {
      id: "t-lgpd",
      protocolo: "ERR-20261231-LGPD",
      workspace_id: "ws-1",
      workspace_name: "Empresa Teste",
      codigo: "[UI:RUNTIME_ERR]",
      descricao: "Erro para cliente 123.456.789-00",
      origem: "/login",
      canal: "crm",
      severidade: "high",
      status: "em_aberto",
      relatorio: "Token Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig123456",
      imagem_url: null,
      fingerprint: "fp",
      ocorrencias_count: 1,
      ocorrencia_at: "2026-12-31T14:00:00.000Z",
      ultima_ocorrencia_at: "2026-12-31T14:00:00.000Z",
      reportado_por_user_id: null,
      reportado_por_email: null,
      suporte_acionado_em: null,
      suporte_acionamentos_count: 0,
      historico_notas: [],
      meta: {
        forensic: {
          feature: "auth.login",
          screen: "/login",
          actionTrigger: "Botão Acessar Plataforma",
          collections: ["workspace_members"],
          screenData: { cpf: "123.456.789-00", email: "user@teste.local" },
          logs: "Falha CPF 123.456.789-00",
          stack: "Error: boom\n    at submit (LoginClient.tsx:10:5)",
        },
      },
      created_at: "2026-12-31T14:00:00.000Z",
      updated_at: "2026-12-31T14:00:00.000Z",
    };

    const content = buildErrorSupportEmailContent({
      ticket,
      appName: "NexusCRM",
      appBaseUrl: "http://127.0.0.1:3000",
    });

    for (const body of [content.text, content.html]) {
      expect(body).toMatch(/Funcionalidade:/i);
      expect(body).toMatch(/Tela:/i);
      expect(body).toMatch(/Botão \/ Ação/i);
      expect(body).toMatch(/Dados da Tela/i);
      expect(body).toMatch(/Logs \/ Breadcrumbs/i);
      expect(body).toMatch(/Stack Trace/i);
      expect(body).toMatch(/Coleções \/ Tabelas/i);
      expect(body).toMatch(/ISO-8601/i);
      expect(body).toMatch(/Ambiente/i);
      expect(body).toMatch(/Versão/i);
      expect(body).toContain("workspace_members");
      expect(body).not.toContain("123.456.789-00");
      expect(body).not.toContain("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9");
    }
  });
});
