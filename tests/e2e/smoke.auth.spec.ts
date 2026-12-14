import { expect, test } from "@playwright/test";

const email = process.env.E2E_EMAIL?.trim();
const password = process.env.E2E_PASSWORD?.trim();

test.describe("Smoke autenticado (somente conta de TESTE)", () => {
  test.skip(
    !email || !password,
    "E2E_EMAIL/E2E_PASSWORD não configurados (conta de TESTE). Pulando smoke autenticado.",
  );

  test("login e navegação somente leitura pelas rotas principais do /app", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto("/login");
    await page.locator('input[type="email"]').fill(email!);
    await page.locator('input[type="password"]').fill(password!);
    await page.getByRole("button", { name: /Acessar Plataforma/i }).click();

    await page.waitForURL(/\/app/);

    const routes = [
      "/app",
      "/app/inbox",
      "/app/deals",
      "/app/knowledge",
      "/app/settings",
      "/app/company",
    ];

    for (const route of routes) {
      const res = await page.goto(route);
      expect(res?.status()).toBeLessThan(500);
      await expect(page.locator("body")).not.toBeEmpty();
    }

    expect(pageErrors).toEqual([]);
  });
});
