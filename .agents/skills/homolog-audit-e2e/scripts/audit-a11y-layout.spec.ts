import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";

const E2E_EMAIL = process.env.E2E_EMAIL?.trim() || "";
const E2E_PASSWORD = process.env.E2E_PASSWORD?.trim() || "";
const repoRoot = path.resolve(__dirname, "../../../..");
const screensDir = path.join(repoRoot, "artifacts", "homolog-audit", "screens");

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "mobile", width: 390, height: 844 },
];

function resolveRoutes(): string[] {
  const fromEnv = process.env.AUDIT_ROUTES?.trim();
  if (fromEnv) {
    return fromEnv
      .split(",")
      .map((r) => r.trim())
      .filter(Boolean);
  }
  const basePublic = ["/login", "/kickoff"];
  if (!E2E_EMAIL || !E2E_PASSWORD) {
    return basePublic;
  }
  const targetsPath = process.env.FAULT_TARGETS_FILE?.trim()
    ? path.resolve(process.env.FAULT_TARGETS_FILE.trim())
    : path.join(__dirname, "fault-targets.json");
  if (fs.existsSync(targetsPath)) {
    const data = JSON.parse(fs.readFileSync(targetsPath, "utf8"));
    if (Array.isArray(data)) {
      const fromTargets = data.map((d: { route?: string }) => d.route).filter(Boolean) as string[];
      return [...new Set([...basePublic, ...fromTargets])];
    }
  }
  return basePublic;
}

function slug(route: string): string {
  return route.replace(/[^a-z0-9]+/gi, "_").replace(/^_|_$/g, "") || "home";
}

const routes = resolveRoutes();

test.describe("Auditoria de Layout Responsivo e Acessibilidade WCAG 2.1 AA", () => {
  test.describe.configure({ retries: 0 });

  test.beforeAll(() => {
    fs.mkdirSync(screensDir, { recursive: true });
  });

  for (const route of routes) {
    test(`layout e axe-core em ${route}`, async ({ page }) => {
      const pageErrors: string[] = [];
      const consoleErrors: string[] = [];
      const badResponses: string[] = [];

      page.on("pageerror", (err) => pageErrors.push(err.message));
      page.on("console", (msg) => {
        if (msg.type() === "error") consoleErrors.push(msg.text());
      });
      page.on("response", (res) => {
        if (res.status() >= 400) badResponses.push(`${res.status()} ${res.url()}`);
      });

      const isProtected = route.startsWith("/app") || route.startsWith("/dashboard");
      if (isProtected && (!E2E_EMAIL || !E2E_PASSWORD)) {
        test.info().annotations.push({
          type: "BLOQUEADO",
          description: `E2E_EMAIL/E2E_PASSWORD ausentes para rota autenticada ${route}.`,
        });
        test.skip(true, `Credenciais ausentes para ${route}`);
        return;
      }

      if (isProtected && E2E_EMAIL && E2E_PASSWORD) {
        await page.goto("/login");
        await page.locator('input[type="email"]').fill(E2E_EMAIL);
        await page.locator('input[type="password"]').fill(E2E_PASSWORD);
        await page.getByRole("button", { name: /Acessar Plataforma/i }).click();
        await page.waitForURL(/\/app/, { timeout: 20_000 });
      }

      for (const vp of VIEWPORTS) {
        await page.setViewportSize({ width: vp.width, height: vp.height });
        const res = await page.goto(route, { waitUntil: "domcontentloaded" });
        expect(res?.status() ?? 0, `HTTP >= 500 em ${route}`).toBeLessThan(500);
        await page.screenshot({
          path: path.join(screensDir, `${slug(route)}_${vp.name}.png`),
          fullPage: true,
        });

        const hasHorizontalOverflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        );
        if (hasHorizontalOverflow) {
          test.info().annotations.push({
            type: "LAYOUT",
            description: `Overflow horizontal em ${route} (${vp.name} ${vp.width}x${vp.height}).`,
          });
        }
      }

      // Axe-core no viewport desktop
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(300);
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();

      const blocking = results.violations.filter(
        (v) => v.impact === "critical" || v.impact === "serious",
      );
      const minor = results.violations.filter(
        (v) => v.impact !== "critical" && v.impact !== "serious",
      );

      if (minor.length > 0) {
        await test.info().attach(`axe-minor-${slug(route)}.json`, {
          body: JSON.stringify(minor, null, 2),
          contentType: "application/json",
        });
      }

      if (consoleErrors.length > 0 || badResponses.length > 0) {
        await test.info().attach(`runtime-errors-${slug(route)}.json`, {
          body: JSON.stringify({ pageErrors, consoleErrors, badResponses }, null, 2),
          contentType: "application/json",
        });
      }

      expect(pageErrors, `pageerror em ${route}`).toEqual([]);
      expect(
        blocking.map((v) => `${v.impact}:${v.id} (${v.nodes.length})`),
        `Violações WCAG critical/serious em ${route}`,
      ).toEqual([]);
    });
  }
});
