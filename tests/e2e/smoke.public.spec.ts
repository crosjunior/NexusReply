import { expect, test } from "@playwright/test";

test.describe("Smoke público (sem login)", () => {
  test("GET / carrega sem erros de console ou página", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    const res = await page.goto("/");
    expect(res?.status()).toBeLessThan(400);
    await expect(page.locator("body")).not.toBeEmpty();
    expect(errors).toEqual([]);
  });

  test("GET /login renderiza campos de e-mail, senha e botão de acesso", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator('input[type="email"]')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await expect(page.getByRole("button", { name: /Acessar Plataforma/i })).toBeVisible();
  });

  test("GET /kickoff responde 200 sem erro 500", async ({ page }) => {
    const res = await page.goto("/kickoff");
    expect(res?.status()).toBe(200);
    await expect(page.locator("body")).not.toBeEmpty();
  });

  test("GET /api/health retorna JSON válido no contrato esperado (200 ou 503)", async ({ request }) => {
    const res = await request.get("/api/health");
    expect([200, 503]).toContain(res.status());

    const json = (await res.json()) as Record<string, unknown>;
    expect(typeof json.ok).toBe("boolean");
    if (json.ok === true) {
      expect(typeof json.db_ms).toBe("number");
      expect(typeof json.jobs_due).toBe("number");
      expect(typeof json.webhook_failed).toBe("number");
      expect("worker_ok" in json).toBe(true);
    } else {
      expect(typeof json.error).toBe("string");
    }
  });

  test("GET /api/webhooks/evolution responde 200 { ok: true }", async ({ request }) => {
    const res = await request.get("/api/webhooks/evolution");
    expect(res.status()).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.ok).toBe(true);
  });

  test("GET /api/webhooks/instagram sem verify token válido responde 403", async ({ request }) => {
    const res = await request.get("/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=invalido");
    expect(res.status()).toBe(403);
  });

  test("GET /app sem sessão redireciona para /login", async ({ page }) => {
    await page.goto("/app");
    await expect(page).toHaveURL(/\/login(\?.*next=%2Fapp)?/);
  });
});
