import { defineConfig, devices } from "@playwright/test";
import path from "node:path";

const targetBaseUrl = process.env.TARGET_BASE_URL?.trim();
if (!targetBaseUrl) {
  throw new Error(
    "TARGET_BASE_URL não definida. Exporte a URL de homologação antes de rodar os testes de auditoria.",
  );
}

// Evita que chamadas locais passem por proxy HTTP do ambiente
const localBypass = "127.0.0.1,localhost";
process.env.NO_PROXY = process.env.NO_PROXY
  ? `${process.env.NO_PROXY},${localBypass}`
  : localBypass;
process.env.no_proxy = process.env.no_proxy
  ? `${process.env.no_proxy},${localBypass}`
  : localBypass;

const repoRoot = path.resolve(__dirname, "../../../..");
const artifactsDir = path.join(repoRoot, "artifacts", "homolog-audit");

export default defineConfig({
  testDir: __dirname,
  testMatch: /audit-.*\.spec\.ts$/,
  timeout: 45_000,
  retries: 0,
  outputDir: path.join(artifactsDir, "test-results"),
  reporter: [
    ["list"],
    ["json", { outputFile: path.join(artifactsDir, "playwright-report.json") }],
  ],
  use: {
    baseURL: targetBaseUrl,
    trace: "retain-on-failure",
    video: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
