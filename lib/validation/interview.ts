// Shared (client + server) rules for interview scheduling and feedback. The server is the authority;
// the client uses the same rules for instant form feedback only.
import { z } from "zod";

/** Interviewer working hours (minutes from midnight, in the organisation time zone), Mon–Fri. */
export const WORK_START = 9 * 60;
export const WORK_END = 18 * 60;
/** Slot grid used when searching for free time. */
export const SLOT_STEP = 30;
export const DURATIONS = [30, 45, 60, 90] as const;
export const DEFAULT_DURATION = { Technical: 60, HR: 45 } as const;

export const PLATFORMS = ["Google Meet", "Zoom", "Microsoft Teams"] as const;
export type Platform = (typeof PLATFORMS)[number];
const PLATFORM_HOSTS: Record<Platform, string[]> = {
  "Google Meet": ["meet.google.com"],
  Zoom: ["zoom.us", "zoom.com"],
  "Microsoft Teams": ["teams.microsoft.com", "teams.live.com"],
};

/** Null when `url` is a usable https meeting link on the chosen platform's domain. */
export function meetingLinkError(platform: Platform, url: string): string | null {
  const v = url.trim();
  if (!v) return "Paste the meeting URL you created on " + platform + ".";
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return "Paste the full meeting URL (starting with https://).";
  }
  if (u.protocol !== "https:") return "The meeting URL must start with https://";
  const host = u.hostname.toLowerCase();
  if (!PLATFORM_HOSTS[platform].some((h) => host === h || host.endsWith(`.${h}`))) return `This doesn't look like a ${platform} link (expected ${PLATFORM_HOSTS[platform][0]}).`;
  return null;
}

/** "HH:mm" ↔ minutes from midnight. */
export const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const fromMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** Saturday/Sunday are not working days. */
export const isWorkingDay = (iso: string) => ![0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay());
export const addDaysIso = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const nextWorkingDay = (iso: string) => {
  let d = addDaysIso(iso, 1);
  while (!isWorkingDay(d)) d = addDaysIso(d, 1);
  return d;
};
/** Two half-open ranges [aStart, aEnd) and [bStart, bEnd) overlap (10:00–11:00 and 11:00–12:00 do not). */
export const overlaps = (aStart: number, aEnd: number, bStart: number, bEnd: number) => aStart < bEnd && aEnd > bStart;

/* --------------------------------- schemas --------------------------------- */
const s = (max: number) => z.string().trim().max(max);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date");
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time");
const duration = z.coerce.number().int().refine((v) => (DURATIONS as readonly number[]).includes(v), "Pick a duration");
const kind = z.enum(["Technical", "HR"]);

/** Working hours / weekday rule for a requested slot; null when fine. */
export function slotError(date: string, time: string, durationMin: number): string | null {
  if (!isWorkingDay(date)) return "Interviews can only be scheduled on working days (Mon–Fri).";
  const start = toMin(time);
  if (start < WORK_START || start + durationMin > WORK_END) return `The interview must fit within working hours (${fromMin(WORK_START)}–${fromMin(WORK_END)}).`;
  return null;
}

export const availabilityQuerySchema = z.object({
  applicationId: s(40).min(1),
  kind: kind.default("Technical"),
  date: isoDate,
  time: hhmm,
  duration,
  excludeInterviewId: s(40).optional(),
});

/** The meeting link is created by the selected provider's API on the server, never typed in. */
export const scheduleSchema = z
  .object({
    applicationId: s(40).min(1),
    kind,
    /** required for technical interviews; HR interviews are hosted by the signed-in HR user */
    interviewerId: s(40).optional(),
    date: isoDate,
    time: hhmm,
    duration,
    round: s(120).min(2, "Enter the round name"),
    platform: z.enum(PLATFORMS),
    /**
     * Manual fallback: an externally created meeting URL. Used only when the selected provider is not
     * connected; when it is, the link is always generated through the provider's API.
     */
    meetingLink: s(2000).optional(),
    recommendationScore: z.number().int().min(0).max(100).optional(),
  })
  .strict();

/** `platform` defaults to the interview's current provider; a different one creates a new meeting there. */
export const rescheduleSchema = z.object({ date: isoDate, time: hhmm, duration, platform: z.enum(PLATFORMS).optional(), meetingLink: s(2000).optional() }).strict();

/** How an interview's meeting link was produced. */
export type LinkSource = "AUTO_GENERATED" | "MANUAL";

export const cancelSchema = z.object({ reason: s(500).min(5, "Give a short reason (at least 5 characters)") }).strict();

export const RECOMMENDATIONS = ["Strong Hire", "Hire", "No Hire", "Strong No Hire"] as const;
export const feedbackSchema = z
  .object({
    ratings: z.array(z.object({ skill: s(80).min(1), score: z.number().int().min(1).max(5) })).min(1).max(12),
    recommendation: z.enum(RECOMMENDATIONS),
    strengths: s(4000).min(5, "Describe at least one strength"),
    weaknesses: s(4000).min(5, "Describe at least one weakness or risk"),
    notes: s(8000).min(20, "At least 20 characters of notes"),
  })
  .strict();

const slot = z.string().regex(/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)-\d{2}:\d{2}$/, "Invalid availability slot");
/** What an interviewer may change on their own profile. */
export const myInterviewerSchema = z
  .object({
    skills: z.array(s(60).min(1)).min(1, "Add at least one skill").max(50).optional(),
    bio: s(2000).optional(),
    availability: z.array(slot).max(100).optional(),
  })
  .strict();
