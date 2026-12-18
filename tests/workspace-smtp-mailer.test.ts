import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  getWorkspaceSmtpPublicConfig,
  isAnyEmailConfigured,
  saveWorkspaceSmtpConfig,
  sendCompanyEmail,
  type WorkspaceMailerDeps,
} from "../src/lib/email/workspace-mailer";

describe("workspace-mailer (prioridade SMTP da Empresa > Resend Global > SMTP Global)", () => {
  const WS_ID = "ws-test-001";

  it("prioriza SMTP da Empresa quando enabled=true e completo, mesmo com Resend e SMTP Global presentes", async () => {
    const sendSmtp = vi.fn().mockResolvedValue(undefined);
    const sendResend = vi.fn().mockResolvedValue({ ok: true, status: 200 });

    const deps: WorkspaceMailerDeps = {
      loadRow: vi.fn().mockResolvedValue({
        workspace_id: WS_ID,
        enabled: true,
        smtp_host: "smtp.empresa.com.br",
        smtp_port: 587,
        smtp_user: "agenda@empresa.com.br",
        smtp_pass_enc: "enc:super-secret",
        smtp_from: "agenda@empresa.com.br",
        smtp_secure: false,
        updated_at: "2026-12-18T00:00:00Z",
        updated_by: "user-1",
      }),
      decryptFn: (enc) => enc.replace(/^enc:/, ""),
      sendSmtp,
      sendResend,
      env: {
        RESEND_API_KEY: "re_global_key",
        EMAIL_FROM: "global@plataforma.com",
        SMTP_HOST: "smtp.global.com",
        SMTP_PORT: "587",
        SMTP_USER: "global@plataforma.com",
        SMTP_PASS: "global-pass",
      },
    };

    const res = await sendCompanyEmail(
      {
        workspaceId: WS_ID,
        to: "cliente@destino.com",
        subject: "Convite de Reunião",
        text: "Detalhes da reunião",
        fromName: "Comercial Empresa",
      },
      deps,
    );

    expect(res.sent).toBe(true);
    expect(res.provider).toBe("workspace_smtp");
    expect(res.recipients).toEqual(["cliente@destino.com"]);
    expect(sendSmtp).toHaveBeenCalledTimes(1);
    expect(sendSmtp).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.empresa.com.br",
        port: 587,
        user: "agenda@empresa.com.br",
        pass: "super-secret",
        from: "Comercial Empresa <agenda@empresa.com.br>",
      }),
    );
    expect(sendResend).not.toHaveBeenCalled();
  });

  it("usa Resend Global quando SMTP da Empresa está desativado (enabled=false), mesmo com SMTP Global presente", async () => {
    const sendSmtp = vi.fn().mockResolvedValue(undefined);
    const sendResend = vi.fn().mockResolvedValue({ ok: true, status: 200 });

    const deps: WorkspaceMailerDeps = {
      loadRow: vi.fn().mockResolvedValue({
        workspace_id: WS_ID,
        enabled: false,
        smtp_host: "smtp.empresa.com.br",
        smtp_port: 587,
        smtp_user: "agenda@empresa.com.br",
        smtp_pass_enc: "enc:super-secret",
        smtp_from: "agenda@empresa.com.br",
        smtp_secure: false,
        updated_at: null,
        updated_by: null,
      }),
      decryptFn: (enc) => enc.replace(/^enc:/, ""),
      sendSmtp,
      sendResend,
      env: {
        RESEND_API_KEY: "re_global_key",
        EMAIL_FROM: "noreply@plataforma.com",
        SMTP_HOST: "smtp.global.com",
        SMTP_USER: "global@plataforma.com",
        SMTP_PASS: "global-pass",
      },
    };

    const res = await sendCompanyEmail(
      {
        workspaceId: WS_ID,
        to: "cliente@destino.com",
        subject: "Teste Resend",
        text: "Corpo do e-mail",
      },
      deps,
    );

    expect(res.sent).toBe(true);
    expect(res.provider).toBe("resend");
    expect(sendResend).toHaveBeenCalledTimes(1);
    expect(sendSmtp).not.toHaveBeenCalled();
  });

  it("faz fallback para SMTP Global quando Resend falha", async () => {
    const sendSmtp = vi.fn().mockResolvedValue(undefined);
    const sendResend = vi.fn().mockResolvedValue({ ok: false, status: 500, bodyText: "Internal Error" });

    const deps: WorkspaceMailerDeps = {
      loadRow: vi.fn().mockResolvedValue(null),
      sendSmtp,
      sendResend,
      env: {
        RESEND_API_KEY: "re_global_key",
        EMAIL_FROM: "noreply@plataforma.com",
        SMTP_HOST: "smtp.global.com",
        SMTP_PORT: "465",
        SMTP_USER: "global@plataforma.com",
        SMTP_PASS: "global-pass",
        SMTP_FROM: "global@plataforma.com",
      },
    };

    const res = await sendCompanyEmail(
      {
        workspaceId: WS_ID,
        to: "cliente@destino.com",
        subject: "Teste Fallback",
        text: "Corpo",
      },
      deps,
    );

    expect(res.sent).toBe(true);
    expect(res.provider).toBe("smtp");
    expect(sendResend).toHaveBeenCalledTimes(1);
    expect(sendSmtp).toHaveBeenCalledTimes(1);
    expect(sendSmtp).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.global.com",
        port: 465,
        secure: true,
      }),
    );
  });

  it("faz fallback do SMTP da Empresa para Resend quando allowFallback é true e reporta erro direto quando allowFallback é false", async () => {
    const sendSmtp = vi.fn().mockRejectedValue(new Error("EAUTH Invalid login"));
    const sendResend = vi.fn().mockResolvedValue({ ok: true, status: 200 });

    const deps: WorkspaceMailerDeps = {
      loadRow: vi.fn().mockResolvedValue({
        workspace_id: WS_ID,
        enabled: true,
        smtp_host: "smtp.empresa.com.br",
        smtp_port: 587,
        smtp_user: "agenda@empresa.com.br",
        smtp_pass_enc: "enc:wrong-pass",
        smtp_from: "agenda@empresa.com.br",
        smtp_secure: false,
        updated_at: null,
        updated_by: null,
      }),
      decryptFn: (enc) => enc.replace(/^enc:/, ""),
      sendSmtp,
      sendResend,
      env: {
        RESEND_API_KEY: "re_global_key",
        EMAIL_FROM: "noreply@plataforma.com",
      },
    };

    const withFallback = await sendCompanyEmail(
      { workspaceId: WS_ID, to: "cliente@destino.com", subject: "A", text: "B" },
      deps,
    );
    expect(withFallback.sent).toBe(true);
    expect(withFallback.provider).toBe("resend");

    const withoutFallback = await sendCompanyEmail(
      { workspaceId: WS_ID, to: "cliente@destino.com", subject: "A", text: "B", allowFallback: false },
      deps,
    );
    expect(withoutFallback.sent).toBe(false);
    expect(withoutFallback.provider).toBe("workspace_smtp");
    expect(withoutFallback.error).toContain("EAUTH");
  });

  it("preserva senha criptografada existente em atualização parcial quando smtp_pass é omitido ou em branco", async () => {
    const savedRows: Array<Record<string, unknown>> = [];

    const deps: WorkspaceMailerDeps = {
      loadRow: vi.fn().mockResolvedValue({
        workspace_id: WS_ID,
        enabled: true,
        smtp_host: "smtp.antigo.com",
        smtp_port: 587,
        smtp_user: "old@empresa.com",
        smtp_pass_enc: "enc:existing-password-cipher",
        smtp_from: "old@empresa.com",
        smtp_secure: false,
        updated_at: "2026-12-17T00:00:00Z",
        updated_by: "user-1",
      }),
      upsertRow: vi.fn().mockImplementation(async (row) => {
        savedRows.push(row as Record<string, unknown>);
      }),
      encryptFn: (plain) => `enc:${plain}`,
      env: {},
    };

    const publicCfg = await saveWorkspaceSmtpConfig(
      WS_ID,
      {
        enabled: true,
        smtp_host: "smtp.novo.com",
        smtp_port: 465,
        smtp_user: "novo@empresa.com",
        smtp_pass: "   ", // em branco: deve manter senha existente
        smtp_from: "novo@empresa.com",
        smtp_secure: true,
      },
      "user-2",
      deps,
    );

    expect(savedRows).toHaveLength(1);
    expect(savedRows[0].smtp_pass_enc).toBe("enc:existing-password-cipher");
    expect(savedRows[0].smtp_host).toBe("smtp.novo.com");
    expect(savedRows[0].smtp_port).toBe(465);
    expect(publicCfg.has_password).toBe(true);
    expect(publicCfg.active_provider).toBe("workspace_smtp");
    // Nunca expõe senha em texto plano no retorno público
    expect("smtp_pass" in publicCfg).toBe(false);
    expect("smtp_pass_enc" in publicCfg).toBe(false);
  });

  it("getWorkspaceSmtpPublicConfig e isAnyEmailConfigured refletem corretamente o estado ativo", async () => {
    const emptyDeps: WorkspaceMailerDeps = {
      loadRow: vi.fn().mockResolvedValue(null),
      env: {},
    };
    expect(await isAnyEmailConfigured(WS_ID, emptyDeps)).toBe(false);
    const pubEmpty = await getWorkspaceSmtpPublicConfig(WS_ID, emptyDeps);
    expect(pubEmpty.active_provider).toBe("none");

    const wsOnlyDeps: WorkspaceMailerDeps = {
      loadRow: vi.fn().mockResolvedValue({
        workspace_id: WS_ID,
        enabled: true,
        smtp_host: "smtp.empresa.com",
        smtp_port: 587,
        smtp_user: "u@empresa.com",
        smtp_pass_enc: "enc:secret",
        smtp_from: "u@empresa.com",
        smtp_secure: false,
        updated_at: null,
        updated_by: null,
      }),
      decryptFn: (s) => s.replace(/^enc:/, ""),
      env: {},
    };
    expect(await isAnyEmailConfigured(WS_ID, wsOnlyDeps)).toBe(true);
    const pubWs = await getWorkspaceSmtpPublicConfig(WS_ID, wsOnlyDeps);
    expect(pubWs.active_provider).toBe("workspace_smtp");
  });
});
