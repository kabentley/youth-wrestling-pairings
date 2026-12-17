import path from "node:path";

import { defineConfig, devices } from "@playwright/test";

// Keep automated tests off the local app's port so open browser tabs never see test data.
const PORT = Number(process.env.E2E_PORT ?? 3006);
const DATABASE_URL = `file:${path.resolve("prisma/e2e.db").replace(/\\/g, "/")}`;
// Never inherit a development or production database for destructive test setup.
process.env.DATABASE_URL = DATABASE_URL;
process.env.NEXTAUTH_URL = `http://localhost:${PORT}`;
process.env.NEXTAUTH_SECRET = "local-playwright-test-secret";

export default defineConfig({
  globalSetup: "./tests/e2e/global-setup.ts",
  testDir: "./tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 2 : 0,
  // Every test resets the same isolated SQLite database.
  workers: 1,
  use: {
    actionTimeout: 15_000,
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  webServer: {
    command: `npm run dev -- --webpack -p ${PORT}`,
    env: { DATABASE_URL, NEXTAUTH_URL: process.env.NEXTAUTH_URL, NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET, NEXT_TELEMETRY_DISABLED: "1", E2E_BUILD: "1" },
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
  ],
});
