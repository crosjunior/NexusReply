import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

interface FaultTargetFill {
  label: string;
  value: string;
  sensitive?: boolean;
  sensitiveSubstring?: string;
}

interface PreInterceptConfig {
  pattern: string;
  status: number;
  json: Record<string, unknown>;
}

interface FaultTarget {
  id: string;
  name: string;
  requiresAuth?: boolean;
  route: string;
  apiPattern: string;
  method?: string;
  actionName: string;
  preIntercept?: PreInterceptConfig;
  fill?: FaultTargetFill[];
}

const TARGET_URL = process.env.TARGET_BASE_URL?.trim() || "";
const MAIL_API_URL = process.env.EMAIL_SINK_API_URL?.trim() || "";
const REQUIRE_EMAIL_SINK = process.env.REQUIRE_EMAIL_SINK === "1";
const E2E_EMAIL = process.env.E2E_EMAIL?.trim() || "";
const E2E_PASSWORD = process.env.E2E_PASSWORD?.trim() || "";

const targetsFile = process.env.FAULT_TARGETS_FILE?.trim()
  ? path.resolve(process.env.FAULT_TARGETS_FILE.trim())
  : path.join(__dirname, "fault-targets.json");

function loadTargets(): FaultTarget[] {
  if (!fs.existsSync(targetsFile)) {
    throw new Error(
      `Arquivo de alvos não encontrado: ${targetsFile}. Gere fault-targets.json na Fase 1 ou defina FAULT_TARGETS_FILE.`,
    );
  }
  const parsed = JSON.parse(fs.readFileSync(targetsFile, "utf8"));
  if (!Array.isArray(parsed)) {
    throw new Error(`Formato inválido em ${targetsFile}: esperado array JSON.`);
  }
  return parsed;
}

const targets = loadTargets();

async function loginIfNeeded(page: Page, requiresAuth: boolean) {
  if (!requiresAuth) return;
  if (!E2E_EMAIL || !E2E_PASSWORD) return;
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(E2E_EMAIL);
  await page.locator('input[type="password"]').fill(E2E_PASSWORD);
  await page.getByRole("button", { name: /Acessar Plataforma/i }).click();
  await page.waitForURL(/\/app/, { timeout: 20_000 });
}

async function applyPreIntercept(page: Page, target: FaultTarget) {
  if (!target.preIntercept) return;
  const cfg = target.preIntercept;
  await page.route(cfg.pattern, async (route) => {
    await route.fulfill({
      status: cfg.status,
      contentType: "application/json",
      json: cfg.json,
    });
  });
}

async function fillAndTrigger(page: Page, target: FaultTarget) {
  await page.goto(target.route);
  for (const field of target.fill || []) {
    await page.getByLabel(new RegExp(field.label, "i")).fill(field.value);
  }
  await page.getByRole("button", { name: new RegExp(target.actionName, "i") }).click();
}

async function assertFriendlyErrorUx(page: Page): Promise<string | null> {
  const alertEl = page
    .locator('[role="alert"]:not(#__next-route-announcer__), [role="status"]')
    .filter({ hasText: /instabilidade|tente novamente|conexão/i })
    .first();
  await expect(alertEl).toBeVisible({ timeout: 8_000 });
  await expect(alertEl).toContainText(/suporte|notificad/i);

  const visibleText = await page.locator("body").innerText();
  expect(visibleText).not.toMatch(
    /TypeError|ReferenceError|PostgrestError|FirestoreError|MongoServerError|at\s+\w+\s+\(|node_modules/i,
  );

  const match = visibleText.match(/ERR-[A-Z0-9-]+/);
  return match ? match[0] : null;
}

async function waitForSupportEmail(protocolCode: string, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await fetch(MAIL_API_URL);
    if (res.ok) {
      const payload = await res.json();
      const messages = payload.messages || payload.data || [];
      const found = messages.find((m: unknown) => JSON.stringify(m).includes(protocolCode));
      if (found) return found;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`E-mail de suporte com protocolo ${protocolCode} não chegou em ${timeoutMs}ms`);
}

function assertEightMandatoryItems(body: string, expectedRoute: string) {
  expect(body).toMatch(/funcionalidade|feature/i);
  expect(body).toContain(expectedRoute);
  expect(body).toMatch(/bot[ãa]o|a[çc][ãa]o/i);
  expect(body).toMatch(/dados da tela/i);
  expect(body).toMatch(/logs/i);
  expect(body).toMatch(/stack trace/i);
  expect(body).toMatch(/cole[çc][õo]es|tabelas/i);
  expect(body).toMatch(/ISO-8601/i);
  expect(body).toMatch(/ambiente/i);
  expect(body).toMatch(/vers[ãa]o/i);
}

test.describe("Auditoria de Tratamento Personalizado de Erro e Alerta ao Suporte", () => {
  test.describe.configure({ retries: 0 });

  for (const target of targets) {
    const methodUpper = (target.method || "POST").toUpperCase();
    const requiresAuth = target.requiresAuth !== false;

    test(`[mocked-500] ${target.id} — ${target.name}`, async ({ page }) => {
      if (requiresAuth && (!E2E_EMAIL || !E2E_PASSWORD)) {
        test.info().annotations.push({
          type: "BLOQUEADO",
          description: `E2E_EMAIL/E2E_PASSWORD não configurados para alvo autenticado ${target.id}.`,
        });
        test.skip(true, `Credenciais ausentes para ${target.id}`);
        return;
      }

      await loginIfNeeded(page, requiresAuth);

      let intercepted = false;
      const protocolSeed = `ERR-QA-${target.id.replace(/[^A-Z0-9]/gi, "").toUpperCase()}`;

      await applyPreIntercept(page, target);
      await page.route(target.apiPattern, async (route) => {
        if (route.request().method().toUpperCase() === methodUpper) {
          intercepted = true;
          await route.fulfill({
            status: 500,
            contentType: "application/json",
            headers: { "x-request-id": protocolSeed },
            json: {
              code: "INTERNAL_UNEXPECTED_ERROR",
              correlationId: protocolSeed,
              message: "Instabilidade momentânea. Equipe de suporte notificada.",
            },
          });
        } else {
          await route.continue();
        }
      });

      await fillAndTrigger(page, target);
      expect(intercepted).toBe(true);

      const protocolId = await assertFriendlyErrorUx(page);
      expect(protocolId, `Protocolo ERR-... ausente na tela para ${target.id}`).not.toBeNull();

      if (!MAIL_API_URL) {
        if (REQUIRE_EMAIL_SINK) {
          throw new Error("EMAIL_SINK_API_URL ausente e REQUIRE_EMAIL_SINK=1.");
        }
        test.info().annotations.push({
          type: "BLOQUEADO",
          description: `EMAIL_SINK_API_URL não configurada; validação de e-mail pulada para ${target.id} (${TARGET_URL}).`,
        });
        return;
      }

      const mail = await waitForSupportEmail(protocolId!);
      const body = JSON.stringify(mail);
      expect(body).toMatch(/funcionalidade|feature/i);
      expect(body).toContain(target.route);
      expect(body).toMatch(/cole[çc][õo]es|tabelas/i);
      expect(body).toMatch(/logs/i);

      for (const field of target.fill || []) {
        if (field.sensitive) {
          expect(body, `Campo sensível "${field.label}" vazou em claro no e-mail (P0 LGPD)!`).not.toContain(
            field.value,
          );
        }
        if (field.sensitiveSubstring) {
          expect(
            body,
            `Trecho sensível de "${field.label}" vazou em claro no e-mail (P0 LGPD)!`,
          ).not.toContain(field.sensitiveSubstring);
        }
      }
    });

    test(`[timeout] ${target.id} — ${target.name}`, async ({ page }) => {
      if (requiresAuth && (!E2E_EMAIL || !E2E_PASSWORD)) {
        test.info().annotations.push({
          type: "BLOQUEADO",
          description: `E2E_EMAIL/E2E_PASSWORD não configurados para alvo autenticado ${target.id}.`,
        });
        test.skip(true, `Credenciais ausentes para ${target.id}`);
        return;
      }

      await loginIfNeeded(page, requiresAuth);

      let intercepted = false;
      await applyPreIntercept(page, target);
      await page.route(target.apiPattern, async (route) => {
        if (route.request().method().toUpperCase() === methodUpper) {
          intercepted = true;
          await route.abort("timedout");
        } else {
          await route.continue();
        }
      });

      await fillAndTrigger(page, target);
      expect(intercepted).toBe(true);
      await assertFriendlyErrorUx(page);
    });

    test(`[offline] ${target.id} — ${target.name}`, async ({ context, page }) => {
      if (requiresAuth && (!E2E_EMAIL || !E2E_PASSWORD)) {
        test.info().annotations.push({
          type: "BLOQUEADO",
          description: `E2E_EMAIL/E2E_PASSWORD não configurados para alvo autenticado ${target.id}.`,
        });
        test.skip(true, `Credenciais ausentes para ${target.id}`);
        return;
      }

      await loginIfNeeded(page, requiresAuth);
      await page.goto(target.route);
      await context.setOffline(true);
      try {
        for (const field of target.fill || []) {
          await page.getByLabel(new RegExp(field.label, "i")).fill(field.value);
        }
        await page.getByRole("button", { name: new RegExp(target.actionName, "i") }).click();
        await assertFriendlyErrorUx(page);
      } finally {
        await context.setOffline(false);
      }
    });
  }

  test("[backend-real-report] Deve sanitizar CPF/senha/JWT e enviar e-mail com os 8 itens obrigatórios", async ({
    request,
  }) => {
    const protocolId = `ERR-QA-REAL-${Date.now().toString().slice(-6)}`;
    const cpf = "123.456.789-00";
    const secretPass = "MinhaSenhaUltraSecreta123";
    const fakeJwt = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signature123456";

    const res = await request.post("/api/errors/report", {
      headers: {
        "Content-Type": "application/json",
        "x-request-id": protocolId,
      },
      data: {
        codigo: "[QA:REAL_BACKEND]",
        correlationId: protocolId,
        feature: "qa.backend_real_report",
        screen: "/login",
        actionTrigger: "Botão Validar Contrato LGPD",
        collections: ["deals", "conversations"],
        screenData: {
          cliente: "qa_e2e_cliente",
          cpf_raw: cpf,
          senha_usuario: secretPass,
          authorization: `Bearer ${fakeJwt}`,
        },
        logs: `Falha ao validar CPF ${cpf} com token ${fakeJwt}`,
        stack: `Error: Falha sintetica QA (${cpf})\n    at handler (src/app/api/errors/report/route.ts:45:11)`,
        message: `Erro controlado QA ${protocolId}`,
      },
    });

    expect(res.status()).toBe(200);
    expect(res.headers()["x-request-id"]).toBe(protocolId);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.ok).toBe(true);
    expect(json.protocolo).toBe(protocolId);

    if (!MAIL_API_URL) {
      if (REQUIRE_EMAIL_SINK) {
        throw new Error("EMAIL_SINK_API_URL ausente e REQUIRE_EMAIL_SINK=1.");
      }
      test.info().annotations.push({
        type: "BLOQUEADO",
        description: "EMAIL_SINK_API_URL não configurada; verificação do e-mail backend pulada.",
      });
      return;
    }

    const mail = await waitForSupportEmail(protocolId);
    const mailBody = JSON.stringify(mail);
    assertEightMandatoryItems(mailBody, "/login");
    expect(mailBody).toContain("deals");
    expect(mailBody).toContain("conversations");
    expect(mailBody).toContain(protocolId);

    // LGPD Art. 46: nenhum dado sensível pode aparecer em claro
    expect(mailBody).not.toContain(cpf);
    expect(mailBody).not.toContain(secretPass);
    expect(mailBody).not.toContain(fakeJwt);
  });
});
