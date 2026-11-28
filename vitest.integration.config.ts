import { defineConfig } from "vitest/config";
import fs from "node:fs";
import path from "node:path";

// Integration tests talk to a real PostgreSQL database. They load .env.e2e.local (an isolated
// schema) and refuse to run unless DATABASE_URL targets `schema=e2e`.
const envFile = path.resolve(__dirname, ".env.e2e.local");
const env: Record<string, string> = {};
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

// Never let real SMTP settings reach integration tests. Prisma Client loads the project .env into
// process.env but doesn't override keys that are already defined, so define them empty here.
// lib/server/email.ts also refuses real SMTP under Vitest as a second guard.
for (const k of ["SMTP_HOST", "SMTP_PORT", "SMTP_SECURE", "SMTP_USER", "SMTP_PASS", "SMTP_FROM", "SMTP_FROM_EMAIL"]) env[k] = "";
env.MAIL_TRANSPORT = "smtp";

export default defineConfig({
  test: { include: ["tests/integration/**/*.test.ts"], environment: "node", env, testTimeout: 30_000, hookTimeout: 60_000, fileParallelism: false },
  resolve: {
    alias: {
      "@": path.resolve(__dirname),
      "server-only": path.resolve(__dirname, "tests/stubs/empty.ts"),
    },
  },
});
