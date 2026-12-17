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

import {
  buildErrorFingerprint,
  generateErrorProtocol,
  getTechSupportEmail,
  isOpenErrorStatus,
  normalizeErrorCode,
  normalizeOriginUrl,
  TECH_SUPPORT_DEFAULT_EMAIL,
  type ErrorTicketRow,
} from "./types";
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
