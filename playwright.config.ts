import { defineConfig } from "@playwright/test";

/**
 * Browser smoke tests. They need the dev login, so run against `next dev` with AUTH_DEV_LOGIN=true
 * and the demo data loaded (npm run db:seed).
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: { baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000" },
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : { command: "npm run dev", url: "http://localhost:3000/en/login", reuseExistingServer: true, timeout: 120_000 },
});
