import "server-only";
import { sendMail } from "../email";
import { log } from "../logger";
import { prisma } from "../db";
import { DEFAULT_TZ } from "../time";

export type MailOutcome = { sent: true } | { sent: false; error: string };

/**
 * Sends one email and records the real outcome in EmailOutbox. `storedText` replaces the body in the
 * outbox when the message carries a secret (activation links are never stored).
 */
export async function deliverEmail(m: { to: string; subject: string; text: string; html?: string; kind: string; interviewId?: string; storedText?: string }): Promise<MailOutcome> {
  let res: Awaited<ReturnType<typeof sendMail>>;
  try {
    res = await sendMail({ to: m.to, subject: m.subject, text: m.text, html: m.html });
  } catch (e) {
    res = { ok: false, error: "Email could not be sent (unexpected error).", transient: true, attempts: 1 };
    log.error("email crashed", { kind: m.kind, err: e instanceof Error ? e.name : "unknown" });
  }
  await prisma.emailOutbox
    .create({
      data: {
        to: m.to,
        subject: m.subject,
        text: m.storedText ?? m.text,
        kind: m.kind,
        interviewId: m.interviewId ?? null,
        status: res.ok ? "Sent" : "Failed",
        attempts: res.attempts,
        lastError: res.ok ? null : res.error,
        sentAt: res.ok ? new Date() : null,
      },
    })
    .catch((e) => log.error("email outbox write failed", { kind: m.kind, err: e instanceof Error ? e.message : "unknown" }));
  return res.ok ? { sent: true } : { sent: false, error: res.error };
}

/** "Mon, 04 Jan 2027" */
export const fmtDay = (d: Date, tz = DEFAULT_TZ) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(d);
/** "04 Jan 2027, 18:30 IST" */
export const fmtDateTime = (d: Date, tz = DEFAULT_TZ) =>
  `${new Intl.DateTimeFormat("en-GB", { timeZone: tz, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d)} ${tz === "Asia/Kolkata" ? "IST" : tz}`;
