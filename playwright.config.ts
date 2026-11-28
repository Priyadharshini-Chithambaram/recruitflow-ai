import { defineConfig } from "@playwright/test";
import fs from "node:fs";

// Load .env / .env.local for SEED_DEFAULT_PASSWORD without extra deps.
for (const f of [".env.local", ".env"]) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

/**
 * E2E tests run against a running app + its database (they create and clean up their own records).
 * Point E2E_BASE_URL at a staging deployment, or run `pnpm build && pnpm start` locally.
 * Uses the system Chrome (channel "chrome"); set E2E_BROWSER_CHANNEL="" and run
 * `npx playwright install chromium` to use the bundled browser instead.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    channel: process.env.E2E_BROWSER_CHANNEL ?? "chrome",
    headless: true,
    trace: "retain-on-failure",
  },
});
