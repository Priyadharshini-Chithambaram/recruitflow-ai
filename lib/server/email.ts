import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

/**
 * Outbound email over SMTP (Nodemailer). Server-only: SMTP settings are read from server env vars
 * (never NEXT_PUBLIC_) and are never returned to clients or written to logs.
 *
 *   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM (or SMTP_FROM_EMAIL)
 *   MAIL_TRANSPORT = smtp (default) | json | disabled
 *     json     → Nodemailer's jsonTransport: the message is rendered but NOT sent (tests / E2E only;
 *                refused in production)
 *     disabled → every send fails with a clear reason
 *
 * Missing or invalid configuration never counts as delivered: `sendMail` returns ok:false with a
 * reason that is safe to show HR (no credentials, no message body).
 */
export type MailMessage = { to: string; subject: string; text: string; html?: string };
export type MailResult = { ok: true; messageId?: string; attempts: number } | { ok: false; error: string; transient: boolean; attempts: number };

export type SmtpConfig = { host: string; port: number; secure: boolean; user?: string; pass?: string; from: string };
type ConfigResult = { ok: true; config: SmtpConfig } | { ok: false; reason: string };

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const FROM_WITH_NAME = /^[^<>]*<([^\s@<>]+@[^\s@<>]+\.[^\s@<>]+)>$/;

/** Pure validation of the SMTP env vars. Reasons name the variable, never its value. */
export function readSmtpConfig(env: Record<string, string | undefined> = process.env): ConfigResult {
  const host = env.SMTP_HOST?.trim();
  if (!host) return { ok: false, reason: "Email is not configured (SMTP_HOST is not set)." };
  const portRaw = env.SMTP_PORT?.trim();
  const port = portRaw ? Number(portRaw) : 587;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, reason: "Email is not configured correctly (SMTP_PORT must be a port number)." };
  const secRaw = env.SMTP_SECURE?.trim().toLowerCase();
  if (secRaw && !["true", "false", "1", "0", "yes", "no"].includes(secRaw)) return { ok: false, reason: "Email is not configured correctly (SMTP_SECURE must be true or false)." };
  const secure = secRaw ? ["true", "1", "yes"].includes(secRaw) : port === 465;
  const user = env.SMTP_USER?.trim() || undefined;
  const pass = env.SMTP_PASS || undefined;
  if (!!user !== !!pass) return { ok: false, reason: "Email is not configured correctly (set both SMTP_USER and SMTP_PASS, or neither)." };
  const from = (env.SMTP_FROM || env.SMTP_FROM_EMAIL || "").trim();
  if (!from) return { ok: false, reason: "Email is not configured (SMTP_FROM is not set)." };
  if (!EMAIL.test(from) && !FROM_WITH_NAME.test(from)) return { ok: false, reason: "Email is not configured correctly (SMTP_FROM must be an email address or \"Name <address>\")." };
  return { ok: true, config: { host, port, secure, user, pass, from: EMAIL.test(from) ? `TalentFlow Recruiting <${from}>` : from } };
}

/** Nodemailer options for a validated config (exported for tests). */
export function smtpTransportOptions(c: SmtpConfig) {
  return {
    host: c.host,
    port: c.port,
    secure: c.secure,
    ...(c.user ? { auth: { user: c.user, pass: c.pass } } : {}),
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    logger: false,
    debug: false,
  };
}

/** Classify a Nodemailer error into a transient flag and an HR-safe message (no server dialogue, no credentials). */
export function classifyMailError(e: unknown): { transient: boolean; error: string } {
  const err = (e ?? {}) as { code?: string; responseCode?: number; command?: string };
  const rc = typeof err.responseCode === "number" ? err.responseCode : undefined;
  switch (err.code) {
    case "EAUTH":
      return { transient: false, error: "The SMTP server rejected the login (check SMTP_USER and SMTP_PASS)." };
    case "ECONNECTION":
    case "ETIMEDOUT":
    case "ESOCKET":
    case "EDNS":
    case "ECONNRESET":
    case "ECONNREFUSED":
      return { transient: true, error: `Could not reach the SMTP server (${err.code}).` };
    case "EENVELOPE":
      return { transient: false, error: "The SMTP server refused the recipient address." };
    case "EMESSAGE":
      return { transient: false, error: "The email could not be built." };
  }
  if (rc && rc >= 400 && rc < 500) return { transient: true, error: `The SMTP server deferred the message (${rc}).` };
  if (rc && rc >= 500) return { transient: false, error: `The SMTP server rejected the message (${rc}).` };
  return { transient: true, error: `Email could not be sent${err.code ? ` (${err.code})` : ""}.` };
}

/* ------------------------------ transports ------------------------------ */
type TestTransport = (msg: MailMessage & { from: string }) => Promise<unknown>;
let testTransport: TestTransport | null = null;
let retryDelayMs = 500;

/**
 * Install a mocked transport (automated tests only; refused in production). It behaves like
 * Nodemailer's `sendMail`: resolve to deliver, throw (optionally with `code` / `responseCode`) to fail.
 * Legacy doubles returning `{ ok: false, error }` are treated as a permanent failure.
 */
export function setMailTransportForTests(t: TestTransport | null, opts: { retryDelayMs?: number } = {}) {
  if (process.env.NODE_ENV === "production") throw new Error("Test mail transport is not allowed in production");
  testTransport = t;
  retryDelayMs = opts.retryDelayMs ?? (t ? 0 : 500);
}

let cached: { key: string; transporter: Transporter } | null = null;
function transporterFor(mode: "smtp" | "json", c: SmtpConfig | null): Transporter {
  const key = mode === "json" ? "json" : JSON.stringify([c!.host, c!.port, c!.secure, c!.user, c!.pass]);
  if (cached?.key !== key) {
    cached?.transporter.close();
    cached = { key, transporter: mode === "json" ? nodemailer.createTransport({ jsonTransport: true }) : nodemailer.createTransport(smtpTransportOptions(c!)) };
  }
  return cached.transporter;
}

function transportMode(): { mode: "test" | "smtp" | "json" } | { mode: "off"; reason: string } {
  if (testTransport) return { mode: "test" };
  const m = (process.env.MAIL_TRANSPORT || "smtp").trim().toLowerCase();
  if (m === "disabled") return { mode: "off", reason: "Email sending is disabled (MAIL_TRANSPORT=disabled)." };
  if (m === "json") {
    if (process.env.NODE_ENV === "production" && !process.env.E2E_ALLOW_JSON_TRANSPORT) return { mode: "off", reason: "MAIL_TRANSPORT=json is for tests only and is refused in production." };
    return { mode: "json" };
  }
  if (m !== "smtp") return { mode: "off", reason: "Email is not configured correctly (MAIL_TRANSPORT must be smtp, json or disabled)." };
  return { mode: "smtp" };
}

/**
 * Hard stop for automated tests: Prisma Client loads the project .env into process.env, so real SMTP
 * settings can appear inside Vitest even though the test config never sets them. Under Vitest, real
 * SMTP is refused unless ALLOW_SMTP_IN_TESTS is set (only the unit test that mocks nodemailer does).
 */
const SMTP_BLOCKED_IN_TESTS = "Email is not configured for automated tests: real SMTP is blocked under Vitest.";
const smtpBlocked = () => !!process.env.VITEST && !process.env.ALLOW_SMTP_IN_TESTS;

/** Whether email can be attempted, and why not. Never includes values. */
export function mailStatus(): { configured: boolean; transport: string; reason?: string } {
  const t = transportMode();
  if (t.mode === "off") return { configured: false, transport: "off", reason: t.reason };
  if (t.mode === "test") return { configured: true, transport: "test" };
  const cfg = readSmtpConfig();
  if (!cfg.ok) return { configured: false, transport: t.mode, reason: cfg.reason };
  if (t.mode === "smtp" && smtpBlocked()) return { configured: false, transport: "off", reason: SMTP_BLOCKED_IN_TESTS };
  return { configured: true, transport: t.mode };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Send one message. Temporary failures (network, 4xx) are retried up to `maxAttempts` times with
 * backoff; permanent failures (auth, 5xx, bad recipient) return immediately.
 */
export async function sendMail(msg: MailMessage, opts: { maxAttempts?: number } = {}): Promise<MailResult> {
  const t = transportMode();
  if (t.mode === "off") return { ok: false, error: t.reason, transient: false, attempts: 0 };
  const cfg = readSmtpConfig();
  if (t.mode !== "test" && !cfg.ok) return { ok: false, error: cfg.reason, transient: false, attempts: 0 };
  if (t.mode === "smtp" && smtpBlocked()) return { ok: false, error: SMTP_BLOCKED_IN_TESTS, transient: false, attempts: 0 };
  const from = cfg.ok ? cfg.config.from : "TalentFlow Recruiting <no-reply@talentflow.test>";
  const max = Math.max(1, Math.min(opts.maxAttempts ?? 3, 5));
  let last = { transient: true, error: "Email could not be sent." };
  for (let attempt = 1; attempt <= max; attempt++) {
    try {
      if (t.mode === "test") {
        const r = (await testTransport!({ ...msg, from })) as { ok?: boolean; error?: string; messageId?: string } | undefined;
        if (r && r.ok === false) return { ok: false, error: r.error ?? "Email could not be sent.", transient: false, attempts: attempt };
        return { ok: true, messageId: r?.messageId, attempts: attempt };
      }
      const info = await transporterFor(t.mode, cfg.ok ? cfg.config : null).sendMail({ from, to: msg.to, subject: msg.subject, text: msg.text, html: msg.html });
      return { ok: true, messageId: info.messageId, attempts: attempt };
    } catch (e) {
      last = classifyMailError(e);
      if (!last.transient || attempt === max) return { ok: false, ...last, attempts: attempt };
      await sleep(retryDelayMs * 3 ** (attempt - 1));
    }
  }
  return { ok: false, ...last, attempts: max };
}
