// Pure, deterministic interview-scheduling rules (no I/O). Used by the server services and the UI.
//
// Working calendar: Monday–Friday, 09:00–18:00 in Asia/Kolkata. The whole interview must fit inside
// working hours, start in the future, and not overlap the interviewer's or the candidate's other
// scheduled interviews (cancelled ones are ignored). The database enforces the overlap rule as well
// (exclusion constraints), so these checks are for suggestions and clear errors, not the last line.
import { hasSkill } from "@/lib/mock/logic";
import { departmentDomains, termKey } from "@/lib/departments";
import { DEFAULT_TZ, utcToZoned, zonedToUtc } from "@/lib/server/time";

export const SCHEDULING_TZ = DEFAULT_TZ;
export const SCHEDULING_TZ_LABEL = "IST";
export const WORK_START_MIN = 9 * 60;
export const WORK_END_MIN = 18 * 60;
export const SLOT_STEP_MIN = 30;
export const SEARCH_WORKING_DAYS = 30;
export const DAY_KEYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

const pad = (n: number) => String(n).padStart(2, "0");
export const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
export const fromMin = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

/** Day of week of a calendar date (0 = Sunday), independent of the machine's time zone. */
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const isWorkingDay = (date: string) => {
  const d = weekdayOf(date);
  return d >= 1 && d <= 5;
};
export const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** Monday of the week containing `date`. */
export const weekStartOf = (date: string) => addDays(date, -((weekdayOf(date) + 6) % 7));
export const todayIn = (now = new Date(), tz = SCHEDULING_TZ) => utcToZoned(now, tz).date;

export const slotInstant = (date: string, time: string, durationMin: number, tz = SCHEDULING_TZ) => {
  const startsAt = zonedToUtc(date, time, tz);
  return { startsAt, endsAt: new Date(startsAt.getTime() + durationMin * 60_000) };
};

/** Why `date time` (+duration) can't be booked by the calendar rules alone, or null. */
export function slotRuleError(date: string, time: string, durationMin: number, now = new Date()): string | null {
  if (!isWorkingDay(date)) return "Interviews can only be scheduled Monday to Friday.";
  const s = toMin(time);
  if (s < WORK_START_MIN || s + durationMin > WORK_END_MIN) return `The whole interview must fit within working hours (09:00–18:00 ${SCHEDULING_TZ_LABEL}).`;
  if (slotInstant(date, time, durationMin).startsAt.getTime() <= now.getTime()) return "That time is in the past. Pick a future slot.";
  return null;
}

/** Every hour block the interview touches must be in the interviewer's published weekly slots ("Mon-10:00"). An empty list = all working hours. */
export function inPublishedAvailability(availability: string[], date: string, time: string, durationMin: number) {
  if (!availability.length) return true;
  const day = DAY_KEYS[weekdayOf(date)];
  const start = toMin(time);
  const end = start + durationMin;
  for (let h = Math.floor(start / 60); h * 60 < end; h++) if (!availability.includes(`${day}-${pad(h)}:00`)) return false;
  return true;
}

/* ------------------------------------------------------------------ */
/* Interviewer ranking                                                  */
/* ------------------------------------------------------------------ */
export type RankingContext = {
  /** the job's required skills (falls back to the candidate's skills when the job lists none) */
  jobSkills: string[];
  candidateSkills: string[];
  candidateExperience: number;
  department: string;
};
export type RankableInterviewer = {
  id: string;
  name: string;
  title: string;
  skills: string[];
  domains: string[];
  experienceYears: number;
  maxPerWeek: number;
  availability: string[];
  /** account activated and not deactivated */
  accountActive: boolean;
  accountStatus?: string;
};
export type RankedInterviewer = {
  id: string;
  name: string;
  title: string;
  eligible: boolean;
  ineligibleReason?: string;
  score: number;
  breakdown: { skills: number; candidateSkills: number; domain: number; seniority: number; load: number };
  matchedSkills: string[];
  domainMatch: boolean;
  experienceYears: number;
  weeklyLoad: number;
  maxPerWeek: number;
  reasons: string[];
};

/**
 * Suitability score (0–100), deterministic:
 *   45  required-skill coverage   matched job skills / job skills
 *   10  candidate-skill overlap   candidate skills the interviewer also has / candidate skills
 *   15  domain                    one of the interviewer's domains is the job department or a domain mapped to it
 *   15  seniority                 5 + 10 × min(1, (interviewer years − candidate years) / 5)
 *   15  load                      15 × (1 − interviews that week / weekly cap)
 * Eligibility (hard rules): account active, at least one matching skill, at least as many years of
 * experience as the candidate. Ties: lower weekly load, then more experience, then interviewer id.
 */
export function rankInterviewers(ctx: RankingContext, list: RankableInterviewer[], weeklyLoad: (interviewerId: string) => number): RankedInterviewer[] {
  const required = ctx.jobSkills.length ? ctx.jobSkills : ctx.candidateSkills;
  const dept = ctx.department.trim().toLowerCase();
  // the department itself, or any domain the catalogue maps to it (e.g. "API Development" for Software Engineering)
  const dd = departmentDomains(ctx.department);
  const deptDomains = new Set([dept, ...[...dd.suggested, ...dd.related].map(termKey)]);
  const ranked = list.map((iv): RankedInterviewer => {
    const matchedSkills = required.filter((s) => hasSkill(iv.skills, s));
    const candMatched = ctx.candidateSkills.filter((s) => hasSkill(iv.skills, s));
    const domainMatch = !!dept && iv.domains.some((d) => deptDomains.has(termKey(d)));
    const load = weeklyLoad(iv.id);
    const cap = Math.max(1, iv.maxPerWeek);
    const gap = iv.experienceYears - ctx.candidateExperience;
    const breakdown = {
      skills: required.length ? (45 * matchedSkills.length) / required.length : 0,
      candidateSkills: ctx.candidateSkills.length ? (10 * candMatched.length) / ctx.candidateSkills.length : 0,
      domain: domainMatch ? 15 : 0,
      seniority: gap >= 0 ? 5 + 10 * Math.min(1, gap / 5) : 0,
      load: 15 * Math.max(0, 1 - load / cap),
    };
    const rounded = Object.fromEntries(Object.entries(breakdown).map(([k, v]) => [k, Math.round(v * 10) / 10])) as RankedInterviewer["breakdown"];
    const score = Math.round(breakdown.skills + breakdown.candidateSkills + breakdown.domain + breakdown.seniority + breakdown.load);
    const ineligibleReason = !iv.accountActive
      ? iv.accountStatus === "Pending activation"
        ? "Account not activated yet"
        : "Account is inactive"
      : !matchedSkills.length
        ? "No matching technical skills"
        : gap < 0
          ? `Less experience (${iv.experienceYears} yrs) than the candidate (${ctx.candidateExperience} yrs)`
          : undefined;
    const reasons = [
      required.length ? `Covers ${matchedSkills.length}/${required.length} required skills${matchedSkills.length ? ` (${matchedSkills.join(", ")})` : ""}` : "No required skills listed",
      domainMatch ? `${ctx.department} domain expertise` : `Domains: ${iv.domains.join(", ") || "—"}`,
      `${iv.experienceYears} yrs experience (candidate ${ctx.candidateExperience})`,
      `${load}/${iv.maxPerWeek} interviews that week`,
    ];
    return { id: iv.id, name: iv.name, title: iv.title, eligible: !ineligibleReason, ineligibleReason, score, breakdown: rounded, matchedSkills, domainMatch, experienceYears: iv.experienceYears, weeklyLoad: load, maxPerWeek: iv.maxPerWeek, reasons };
  });
  return ranked.sort(
    (a, b) =>
      Number(b.eligible) - Number(a.eligible) ||
      b.score - a.score ||
      a.weeklyLoad - b.weeklyLoad ||
      b.experienceYears - a.experienceYears ||
      a.id.localeCompare(b.id, "en", { numeric: true }),
  );
}

/* ------------------------------------------------------------------ */
/* Slot search                                                          */
/* ------------------------------------------------------------------ */
export type Booking = { start: number; end: number; date: string };
export type SearchHost = {
  id: string;
  /** published weekly slots; empty = any working hour */
  availability: string[];
  /** weekly cap (null = no cap, e.g. HR hosts) */
  maxPerWeek: number | null;
  /** the host's non-cancelled interviews (scheduled and completed) in and around the window */
  bookings: Booking[];
};
export type SlotCheck = { ok: true } | { ok: false; reason: "rules" | "busy" | "candidate" | "availability" | "cap"; message: string };

const overlaps = (b: Booking, s: number, e: number) => b.start < e && b.end > s;

/** Can `host` take an interview at `date time`? Candidate bookings are checked too. */
export function checkHostSlot(host: SearchHost, candidateBusy: Booking[], date: string, time: string, durationMin: number, now = new Date()): SlotCheck {
  const rule = slotRuleError(date, time, durationMin, now);
  if (rule) return { ok: false, reason: "rules", message: rule };
  const { startsAt, endsAt } = slotInstant(date, time, durationMin);
  const s = startsAt.getTime();
  const e = endsAt.getTime();
  if (host.bookings.some((b) => overlaps(b, s, e))) return { ok: false, reason: "busy", message: "Already has an interview at that time." };
  if (candidateBusy.some((b) => overlaps(b, s, e))) return { ok: false, reason: "candidate", message: "The candidate already has an interview at that time." };
  if (!inPublishedAvailability(host.availability, date, time, durationMin)) return { ok: false, reason: "availability", message: "Outside the interviewer's published availability." };
  if (host.maxPerWeek != null) {
    const wk = weekStartOf(date);
    const count = host.bookings.filter((b) => weekStartOf(b.date) === wk).length;
    if (count >= host.maxPerWeek) return { ok: false, reason: "cap", message: `Weekly limit reached (${host.maxPerWeek} interviews).` };
  }
  return { ok: true };
}

export type SlotSuggestion = { hostId: string; date: string; time: string; exact: boolean; sameDay: boolean; workingDayOffset: number };

/**
 * Scheduling priority:
 *  1. the requested time with the best-ranked host who is free;
 *  2. the requested time with the next hosts in rank order;
 *  3. the nearest free time on the same working day (closest to the requested time; later wins a tie);
 *  4. the following working days, up to `maxWorkingDays` in total, same ordering by time of day.
 * `hosts` must already be in rank order. Returns null when nothing is free.
 */
export function searchSlot(opts: { hosts: SearchHost[]; candidateBusy: Booking[]; date: string; time: string; durationMin: number; now?: Date; maxWorkingDays?: number }): SlotSuggestion | null {
  const now = opts.now ?? new Date();
  const max = opts.maxWorkingDays ?? SEARCH_WORKING_DAYS;
  const req = toMin(opts.time);
  const today = todayIn(now);
  const startDate = opts.date < today ? today : opts.date;
  const times: number[] = [];
  for (let t = WORK_START_MIN; t + opts.durationMin <= WORK_END_MIN; t += SLOT_STEP_MIN) times.push(t);
  const ordered = (exactFirst: boolean) => {
    const list = [...times].sort((a, b) => Math.abs(a - req) - Math.abs(b - req) || b - a);
    // the requested time itself, even when it is not on the 30-minute grid
    if (exactFirst && req >= WORK_START_MIN && req + opts.durationMin <= WORK_END_MIN) return [req, ...list.filter((t) => t !== req)];
    return list;
  };
  let d = startDate;
  for (let seen = 0; seen < max; d = addDays(d, 1)) {
    if (!isWorkingDay(d)) continue;
    seen++;
    const first = d === opts.date;
    for (const t of ordered(first)) {
      for (const h of opts.hosts) {
        if (checkHostSlot(h, opts.candidateBusy, d, fromMin(t), opts.durationMin, now).ok) {
          return { hostId: h.id, date: d, time: fromMin(t), exact: first && t === req, sameDay: d === opts.date, workingDayOffset: seen - 1 };
        }
      }
    }
  }
  return null;
}

/** Free start times for `host` on `date` (grid of SLOT_STEP_MIN), e.g. for an "other times" picker. */
export function freeTimesOn(host: SearchHost, candidateBusy: Booking[], date: string, durationMin: number, now = new Date()) {
  const out: string[] = [];
  for (let t = WORK_START_MIN; t + durationMin <= WORK_END_MIN; t += SLOT_STEP_MIN) if (checkHostSlot(host, candidateBusy, date, fromMin(t), durationMin, now).ok) out.push(fromMin(t));
  return out;
}

export type SlotCell = { time: string; free: boolean; reason?: Extract<SlotCheck, { ok: false }>["reason"]; message?: string };

/**
 * Every working-hour start time on `date` for `host`, with whether it can be booked and why not
 * (past, outside hours, host busy, candidate busy, …). Used for manual slot selection: no suggestion,
 * no ranking — only the same availability rules the booking itself enforces.
 */
export function slotGrid(host: SearchHost, candidateBusy: Booking[], date: string, durationMin: number, now = new Date()): SlotCell[] {
  const out: SlotCell[] = [];
  for (let t = WORK_START_MIN; t + durationMin <= WORK_END_MIN; t += SLOT_STEP_MIN) {
    const c = checkHostSlot(host, candidateBusy, date, fromMin(t), durationMin, now);
    out.push(c.ok ? { time: fromMin(t), free: true } : { time: fromMin(t), free: false, reason: c.reason, message: c.message });
  }
  return out;
}
