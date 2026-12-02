import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests drive a real browser against the real stack.
 * Before running: `pnpm infra:up`, `pnpm db:migrate`, `pnpm build`. Then `pnpm test:e2e`.
 * Playwright starts api, worker and web for you (or reuses ones already running locally).
 */
export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      // API + background worker together (the worker sends the ticket emails)
      command: 'concurrently -k -n api,worker "node ../api/dist/main.js" "node ../worker/dist/main.js"',
      url: "http://localhost:4000/api/v1/health/ready",
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: "pnpm start",
      url: "http://localhost:3000",
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
});
