import { defineConfig, devices } from "@playwright/test";

// Garante que chamadas locais do Playwright/webServer não passem por proxy HTTP do ambiente
const localBypass = "127.0.0.1,localhost";
process.env.NO_PROXY = process.env.NO_PROXY ? `${process.env.NO_PROXY},${localBypass}` : localBypass;
process.env.no_proxy = process.env.no_proxy ? `${process.env.no_proxy},${localBypass}` : localBypass;

const baseURL = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 30_000,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npm run start -- -H 127.0.0.1 -p 3000",
        url: "http://127.0.0.1:3000/login",
        reuseExistingServer: true,
        timeout: 60_000,
      },
});
