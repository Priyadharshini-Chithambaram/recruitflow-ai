import "server-only";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { z } from "zod";
import type { Feedback, Interview, Interviewer } from "@/lib/mock/types";
import { hasSkill, statusForStage } from "@/lib/mock/logic";
import {
  SLOT_STEP,
  WORK_END,
  WORK_START,
  addDaysIso,
  fromMin,
  isWorkingDay,
  meetingLinkError,
  nextWorkingDay,
  overlaps,
  slotError,
  toMin,
  type availabilityQuerySchema,
  type cancelSchema,
  type feedbackSchema,
  type myInterviewerSchema,
  type rescheduleSchema,
  type scheduleSchema,
  type LinkSource,
  type Platform,
} from "@/lib/validation/interview";
import { PROVIDER_LABEL, isProviderIdLike, providerIdOf, type ProviderId } from "@/lib/validation/meeting-providers";
import { ProviderError, cancelMeeting, createMeeting, providerReadiness, tryReadyProvider, updateMeeting } from "./meeting-providers";
import type { MeetingSpec } from "../meetings/providers";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import { sendMail } from "../email";
import { interviewEmail } from "../email-templates";
import { log } from "../logger";
import type { SessionUser } from "../session";
import { DEFAULT_TZ, utcToZoned, zonedToUtc } from "../time";
import { dateOnly, stamp } from "./candidates";

type Tx = Prisma.TransactionClient;
/** Mock-layer id used by the UI for interviews hosted by HR (they have no Interviewer row). */
const HR_HOST = "HR-1";
/** How many working days the automatic search looks ahead. */
const SEARCH_DAYS = 30;
const TZ = DEFAULT_TZ;
const TZ_LABEL = "IST";

/* --------------------------------- mapping --------------------------------- */
const ivInclude = {
  application: { select: { candidateId: true, candidate: { select: { name: true, email: true } }, job: { select: { title: true } } } },
  interviewer: { select: { name: true, email: true } },
  hostUser: { select: { name: true, email: true } },
} satisfies Prisma.InterviewInclude;
type IvRow = Prisma.InterviewGetPayload<{ include: typeof ivInclude }>;

/** AUTO_GENERATED = created through a provider API; MANUAL = URL pasted by HR. */
const linkSourceOf = (meetingSource: string): LinkSource | undefined => (isProviderIdLike(meetingSource) ? "AUTO_GENERATED" : meetingSource === "manual" ? "MANUAL" : undefined);

function toInterview(r: IvRow): Interview {
  const z = utcToZoned(r.startsAt, r.timezone || TZ);
  return {
    id: r.id,
    applicationId: r.applicationId,
    candidateId: r.application.candidateId,
    interviewerId: r.interviewerId ?? HR_HOST,
    interviewer: r.interviewer?.name ?? r.hostUser?.name ?? "HR",
    kind: r.kind as Interview["kind"],
    round: r.round,
    date: z.date,
    time: z.time,
    duration: r.duration,
    mode: r.mode as Interview["mode"],
    provider: r.provider as Interview["provider"],
    meetingLink: r.meetingLink ?? undefined,
    meetingSource: r.meetingSource as Interview["meetingSource"],
    meetingStatus: r.meetingStatus as Interview["meetingStatus"],
    linkSource: linkSourceOf(r.meetingSource),
    status: r.status as Interview["status"],
    feedback: r.feedback as Interview["feedback"],
    recommendationScore: r.recommendationScore ?? undefined,
    rescheduledFrom: r.rescheduledFrom ?? undefined,
    cancelReason: r.cancelReason ?? undefined,
    createdAt: stamp(r.createdAt),
  };
}

const fbInclude = { interviewer: { select: { name: true } }, application: { select: { candidateId: true } }, interview: { select: { round: true } } } satisfies Prisma.FeedbackInclude;
type FbRow = Prisma.FeedbackGetPayload<{ include: typeof fbInclude }>;
const toFeedback = (f: FbRow): Feedback => ({
  id: f.id,
  interviewId: f.interviewId,
  applicationId: f.applicationId,
  candidateId: f.application.candidateId,
  interviewerId: f.interviewerId,
  interviewer: f.interviewer.name,
  round: f.round,
  ratings: f.ratings as Feedback["ratings"],
  overall: f.overall,
  recommendation: f.recommendation as Feedback["recommendation"],
  strengths: f.strengths,
  weaknesses: f.weaknesses,
  notes: f.notes,
  submittedAt: dateOnly(f.submittedAt),
  updatedAt: f.updatedAt ? stamp(f.updatedAt) : undefined,
});

type IvProfile = Prisma.InterviewerGetPayload<object>;
const toInterviewerProfile = (r: IvProfile): Interviewer =>
  ({ id: r.id, name: r.name, email: r.email, title: r.title, department: r.department, skills: r.skills, domains: r.domains, experienceYears: r.experienceYears, availability: r.availability, bio: r.bio }) as Interviewer;

/**
 * Interviews, scorecards and interviewer profiles for the signed-in user.
 * HR sees everything; an interviewer sees only their own interviews, their own scorecards and their own profile.
 */
export async function interviewWorkspace(user: SessionUser) {
  if (user.role === "interviewer") {
    const me = user.interviewerId;
    if (!me) return { interviews: [], feedbacks: [], interviewers: [] };
    const [ivs, fbs, profile] = await Promise.all([
      prisma.interview.findMany({ where: { interviewerId: me }, include: ivInclude, orderBy: { startsAt: "asc" } }),
      prisma.feedback.findMany({ where: { interviewerId: me }, include: fbInclude, orderBy: { submittedAt: "desc" } }),
      prisma.interviewer.findUnique({ where: { id: me } }),
    ]);
    return { interviews: ivs.map(toInterview), feedbacks: fbs.map(toFeedback), interviewers: profile ? [toInterviewerProfile(profile)] : [] };
  }
  const [ivs, fbs, profiles] = await Promise.all([
    prisma.interview.findMany({ include: ivInclude, orderBy: { startsAt: "asc" } }),
    prisma.feedback.findMany({ include: fbInclude, orderBy: { submittedAt: "desc" } }),
    prisma.interviewer.findMany({ orderBy: { name: "asc" } }),
  ]);
  return { interviews: ivs.map(toInterview), feedbacks: fbs.map(toFeedback), interviewers: profiles.map(toInterviewerProfile) };
}

/* --------------------------------- ranking --------------------------------- */
const appInclude = { candidate: true, job: true } satisfies Prisma.ApplicationInclude;
type AppRow = Prisma.ApplicationGetPayload<{ include: typeof appInclude }>;

async function loadApplication(id: string) {
  const app = await prisma.application.findUnique({ where: { id }, include: appInclude });
  if (!app) throw new ApiError(404, "Application not found");
  return app;
}

export type RankedInterviewer = {
  id: string;
  name: string;
  title: string;
  experienceYears: number;
  skills: string[];
  score: number;
  /** skill match + at least the candidate's experience + an activated account */
  suitable: boolean;
  active: boolean;
  reasons: string[];
};

/**
 * Suitable interviewers for a candidate, best first. An interviewer is suitable when they cover at least
 * one skill the job requires and have at least as much experience as the candidate (so they can assess them).
 * Score (0–100): job skills covered 55 + candidate skills covered 15 + department/domain 15 + seniority margin 15.
 */
export async function rankInterviewers(app: AppRow): Promise<RankedInterviewer[]> {
  const rows = await prisma.interviewer.findMany({ include: { user: { select: { active: true } } } });
  const required = app.job.skills.length ? app.job.skills : app.candidate.skills;
  const candSkills = app.candidate.skills;
  const candExp = app.candidate.experience;
  const dept = app.job.department.toLowerCase();
  return rows
    .map((iv) => {
      const reqMatch = required.filter((s) => hasSkill(iv.skills, s));
      const candMatch = candSkills.filter((s) => hasSkill(iv.skills, s));
      const domain = iv.department.toLowerCase() === dept || iv.domains.some((d) => d.toLowerCase() === dept);
      const margin = iv.experienceYears - candExp;
      const expOk = margin >= 0;
      const active = !!iv.user?.active;
      const score = Math.round(
        (reqMatch.length / Math.max(1, required.length)) * 55 +
          (candMatch.length / Math.max(1, candSkills.length)) * 15 +
          (domain ? 15 : 0) +
          (expOk ? Math.min(1, (margin + 1) / 5) * 15 : 0),
      );
      const reasons = [
        reqMatch.length ? `Covers ${reqMatch.length}/${required.length} job skills (${reqMatch.slice(0, 4).join(", ")}${reqMatch.length > 4 ? "…" : ""})` : "No overlap with the job's skills",
        expOk ? `${iv.experienceYears} yrs vs candidate's ${candExp} yrs` : `Less experienced than the candidate (${iv.experienceYears} vs ${candExp} yrs)`,
        domain ? `${app.job.department} domain` : `Domain: ${iv.domains.join(", ") || iv.department}`,
        ...(active ? [] : ["Account not activated yet"]),
      ];
      return { id: iv.id, name: iv.name, title: iv.title, experienceYears: iv.experienceYears, skills: iv.skills, score, suitable: active && reqMatch.length > 0 && expOk, active, reasons };
    })
    .sort((a, b) => Number(b.suitable) - Number(a.suitable) || b.score - a.score || b.experienceYears - a.experienceYears);
}

/* ------------------------------- availability ------------------------------- */
/** Someone whose calendar is checked: a technical interviewer, or the HR user hosting an HR interview. */
type Host = { key: string; name: string; where: Prisma.InterviewWhereInput };
const interviewerHost = (id: string, name: string): Host => ({ key: id, name, where: { interviewerId: id } });
const hrHost = (user: SessionUser): Host => ({ key: HR_HOST, name: user.name, where: { hostUserId: user.id } });

type Busy = { start: number; end: number; candidate: string };

function todayInTz() {
  const z = utcToZoned(new Date(), TZ);
  return { date: z.date, minutes: toMin(z.time) };
}

/** Wall-clock minutes of `at` on `date` (clamped to the day). */
function minutesOn(at: Date, date: string) {
  const z = utcToZoned(at, TZ);
  return z.date < date ? 0 : z.date > date ? 24 * 60 : toMin(z.time);
}

/** Scheduled bookings on `date` for each host, plus the candidate's own bookings (with anyone). */
async function bookingsOn(hosts: Host[], candidateId: string, date: string, excludeId?: string) {
  const from = zonedToUtc(date, "00:00", TZ);
  const to = zonedToUtc(addDaysIso(date, 1), "00:00", TZ);
  const rows = await prisma.interview.findMany({
    where: {
      status: "Scheduled",
      startsAt: { lt: to },
      endsAt: { gt: from },
      ...(excludeId && { id: { not: excludeId } }),
      OR: [...hosts.map((h) => h.where), { application: { candidateId } }],
    },
    select: { interviewerId: true, hostUserId: true, startsAt: true, endsAt: true, application: { select: { candidateId: true, candidate: { select: { name: true } } } } },
  });
  const toBusy = (r: (typeof rows)[number]): Busy => ({ start: minutesOn(r.startsAt, date), end: minutesOn(r.endsAt, date), candidate: r.application.candidate.name });
  const byHost = new Map<string, Busy[]>();
  for (const h of hosts) {
    const w = h.where as { interviewerId?: string; hostUserId?: string };
    byHost.set(h.key, rows.filter((r) => (w.interviewerId ? r.interviewerId === w.interviewerId : r.hostUserId === w.hostUserId)).map(toBusy));
  }
  return { byHost, candidate: rows.filter((r) => r.application.candidateId === candidateId).map(toBusy) };
}

/** Start times (HH:mm) of free slots of `duration` minutes inside working hours on `date`. */
function freeSlots(busy: Busy[], candidateBusy: Busy[], date: string, duration: number): string[] {
  const today = todayInTz();
  if (date < today.date || !isWorkingDay(date)) return [];
  const earliest = date === today.date ? Math.ceil((today.minutes + 1) / SLOT_STEP) * SLOT_STEP : 0;
  const out: string[] = [];
  for (let t = WORK_START; t + duration <= WORK_END; t += SLOT_STEP) {
    if (t < earliest) continue;
    if ([...busy, ...candidateBusy].some((b) => overlaps(t, t + duration, b.start, b.end))) continue;
    out.push(fromMin(t));
  }
  return out;
}

type DayView = { date: string; hosts: { id: string; booked: { start: string; end: string; candidate: string }[]; free: string[] }[]; candidateBooked: { start: string; end: string }[] };

async function dayView(hosts: Host[], candidateId: string, date: string, duration: number, excludeId?: string): Promise<DayView> {
  const b = await bookingsOn(hosts, candidateId, date, excludeId);
  return {
    date,
    hosts: hosts.map((h) => {
      const busy = b.byHost.get(h.key) ?? [];
      return { id: h.key, booked: busy.sort((x, y) => x.start - y.start).map((x) => ({ start: fromMin(x.start), end: fromMin(x.end), candidate: x.candidate })), free: freeSlots(busy, b.candidate, date, duration) };
    }),
    candidateBooked: b.candidate.map((x) => ({ start: fromMin(x.start), end: fromMin(x.end) })),
  };
}

/**
 * Availability check + automatic interviewer selection.
 *  1. the requested time with each suitable interviewer, best ranked first;
 *  2. otherwise the nearest free slot that day (later slots first), best ranked first;
 *  3. otherwise the next working day, same process — up to SEARCH_DAYS working days ahead.
 * Overlap is checked on time ranges (10:30–11:30 blocks 11:00–12:00), never on exact start times.
 */
export async function findAvailability(user: SessionUser, q: z.infer<typeof availabilityQuerySchema>) {
  const app = await loadApplication(q.applicationId);
  const today = todayInTz();
  if (q.date < today.date) throw new ApiError(400, "The date cannot be in the past.");

  const ranked: RankedInterviewer[] =
    q.kind === "HR"
      ? [{ id: HR_HOST, name: user.name, title: user.title || "HR", experienceYears: 0, skills: [], score: 100, suitable: true, active: true, reasons: ["HR interviews are hosted by you"] }]
      : await rankInterviewers(app);
  const hostsAll = q.kind === "HR" ? [hrHost(user)] : ranked.filter((r) => r.active).map((r) => interviewerHost(r.id, r.name));
  const pickable = q.kind === "HR" ? hostsAll : hostsAll.filter((h) => ranked.find((r) => r.id === h.key)?.suitable);

  const base = {
    candidate: { name: app.candidate.name, experience: app.candidate.experience, skills: app.candidate.skills },
    job: { title: app.job.title, department: app.job.department, skills: app.job.skills },
    kind: q.kind,
    duration: q.duration,
    requested: { date: q.date, time: q.time },
    ranked,
  };
  const requested = () => dayView(hostsAll, app.candidateId, q.date, q.duration, q.excludeInterviewId);
  if (!pickable.length) {
    const day = await requested();
    return { ...base, suggestion: null, message: "No suitable interviewer found: nobody with an activated account covers the job's skills with at least the candidate's experience.", day, requestedDay: day };
  }

  const pref = toMin(q.time);
  let date = isWorkingDay(q.date) ? q.date : nextWorkingDay(q.date);
  for (let i = 0; i < SEARCH_DAYS; i++, date = nextWorkingDay(date)) {
    const day = await dayView(pickable, app.candidateId, date, q.duration, q.excludeInterviewId);
    const free = (key: string) => day.hosts.find((h) => h.id === key)?.free ?? [];
    let pick: { host: Host; time: string } | null = null;
    // 1. requested time, in rank order
    for (const h of pickable) if (free(h.key).includes(q.time)) { pick = { host: h, time: q.time }; break; }
    // 2. nearest other time that day: later slots first (11:00 after a 10:00–11:00 booking), then earlier ones
    if (!pick) {
      const times = [...new Set(pickable.flatMap((h) => free(h.key)))].sort((a, b) => {
        const da = toMin(a) - pref, db = toMin(b) - pref;
        return (da < 0 ? 1 : 0) - (db < 0 ? 1 : 0) || Math.abs(da) - Math.abs(db);
      });
      outer: for (const t of times) for (const h of pickable) if (free(h.key).includes(t)) { pick = { host: h, time: t }; break outer; }
    }
    if (!pick) continue;
    const r = ranked.find((x) => x.id === pick!.host.key)!;
    const rank = ranked.filter((x) => x.suitable).indexOf(r) + 1;
    const notes: string[] = [];
    // if (date !== q.date) notes.push(isWorkingDay(q.date) ? `No suitable interviewer was free on ${q.date}; moved to the next working day.` : `${q.date} is not a working day; moved to the next working day.`);
    if (pick.time !== q.time) notes.push(`No suitable interviewer was free at ${q.time}; this is the nearest free slot.`);
    else if (rank > 1) notes.push(`Higher-ranked interviewers are booked at ${q.time}; #${rank} is free.`);
    const fullDay = await dayView(hostsAll, app.candidateId, date, q.duration, q.excludeInterviewId);
    return {
      ...base,
      suggestion: { interviewerId: r.id, interviewerName: r.name, score: r.score, rank, date, time: pick.time, end: fromMin(toMin(pick.time) + q.duration), note: notes[0] ?? "" },
      message: null,
      day: fullDay,
      requestedDay: date === q.date ? fullDay : await dayView(hostsAll, app.candidateId, q.date, q.duration, q.excludeInterviewId),
    };
  }
  const day = await requested();
  return { ...base, suggestion: null, message: `No suitable interviewer is free in the next ${SEARCH_DAYS} working days.`, day, requestedDay: day };
}

/* -------------------------------- booking -------------------------------- */
function assertSlot(date: string, time: string, duration: number) {
  const err = slotError(date, time, duration);
  if (err) throw new ApiError(400, err);
  const today = todayInTz();
  if (date < today.date || (date === today.date && toMin(time) <= today.minutes)) throw new ApiError(400, "The interview time must be in the future.");
}

/**
 * Re-checks the slot inside the booking transaction. The Postgres exclusion constraint
 * (interview_no_overlap / interview_host_no_overlap) is the final guard against two HR users
 * booking the same interviewer at the same moment.
 */
async function assertFree(tx: Tx, host: Host, candidateId: string, startsAt: Date, endsAt: Date, excludeId?: string) {
  const clash = await tx.interview.findFirst({
    where: { status: "Scheduled", startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, ...(excludeId && { id: { not: excludeId } }), OR: [host.where, { application: { candidateId } }] },
    select: { interviewerId: true, hostUserId: true, startsAt: true, endsAt: true, application: { select: { candidateId: true } } },
  });
  if (!clash) return;
  const range = `${utcToZoned(clash.startsAt, TZ).time}–${utcToZoned(clash.endsAt, TZ).time}`;
  const w = host.where as { interviewerId?: string; hostUserId?: string };
  const hostClash = w.interviewerId ? clash.interviewerId === w.interviewerId : clash.hostUserId === w.hostUserId;
  throw new ApiError(409, hostClash ? `${host.name} is already booked ${range} on that day. Pick another available slot.` : `The candidate already has an interview ${range} on that day. Pick another slot.`);
}

const isOverlapViolation = (e: unknown) => /interview_(host_)?no_overlap|exclusion constraint/i.test(e instanceof Error ? e.message : String(e));
const overlapError = (name: string) => new ApiError(409, `${name} was just booked for an overlapping time by someone else. Pick another available slot.`);

async function resolveHost(user: SessionUser, kind: "Technical" | "HR", interviewerId?: string): Promise<Host & { email: string }> {
  if (kind === "HR") return { ...hrHost(user), email: user.email };
  if (!interviewerId) throw new ApiError(400, "Select an interviewer.");
  const iv = await prisma.interviewer.findUnique({ where: { id: interviewerId }, include: { user: { select: { active: true } } } });
  if (!iv) throw new ApiError(404, "Interviewer not found");
  if (!iv.user?.active) throw new ApiError(409, `${iv.name} hasn't activated their account yet, so they can't be assigned interviews.`);
  return { ...interviewerHost(iv.id, iv.name), email: iv.email };
}

/* ------------------------------- provider meetings ------------------------------- */
const meetingSpec = (row: { round: string; candidate: string; job: string; host: string }, startsAt: Date, endsAt: Date): MeetingSpec => ({
  title: `${row.round}: ${row.candidate} · ${row.job}`,
  description: `TalentFlow ${row.round} for the ${row.job} role.\nCandidate: ${row.candidate}\nInterviewer: ${row.host}`,
  startsAt,
  endsAt,
  timezone: TZ,
  requestId: randomUUID(),
});

function providerFor(platform: string): ProviderId {
  const id = providerIdOf(platform);
  if (!id) throw new ApiError(400, "Pick a meeting provider.");
  return id;
}

/** A provider meeting that couldn't be created/updated: nothing was saved and no emails were sent. */
function meetingFailed(id: ProviderId, e: unknown, what: "scheduled" | "rescheduled") {
  if (!(e instanceof ProviderError)) return e;
  return new ApiError(502, `Couldn't ${what === "scheduled" ? "create" : "update"} the ${PROVIDER_LABEL[id]} meeting. ${e.message.replace(/\.?$/, ".")} The interview was not ${what} and no emails were sent. Retry, or choose another connected provider.`, { code: "meeting_failed", provider: id });
}

/** The link must be a real https link on the provider's domain before anything is saved or emailed. */
function assertJoinUrl(platform: Platform, url: string | null | undefined): string {
  if (!url || meetingLinkError(platform, url)) throw new ProviderError(`${platform} returned an invalid meeting link.`);
  return url;
}

/**
 * Decides how the meeting link is produced. Provider connected → AUTO_GENERATED through its API (any pasted
 * link is ignored). Not connected → MANUAL: the pasted link is required and must be a valid https link on
 * that provider's domain; `keep` is an existing manual link that may be reused when rescheduling.
 */
async function linkPlan(platform: Platform, pasted: string | undefined, keep?: string | null) {
  const pid = providerFor(platform);
  const secrets = await tryReadyProvider(pid);
  if (secrets) return { source: "AUTO_GENERATED" as const, pid, secrets };
  const url = pasted?.trim() || keep?.trim() || "";
  if (!url) {
    const r = (await providerReadiness()).find((x) => x.id === pid)!;
    throw new ApiError(400, `${r.message} Or paste a ${platform} meeting link created outside TalentFlow.`, { code: "meeting_link_required", provider: pid, fieldErrors: { meetingLink: [`Paste the ${platform} meeting link (${platform} is not connected, so it can't be generated).`] } });
  }
  const err = meetingLinkError(platform, url);
  if (err) throw new ApiError(400, err, { code: "invalid_meeting_link", fieldErrors: { meetingLink: [err] } });
  return { source: "MANUAL" as const, pid, url };
}

export async function scheduleInterview(user: SessionUser, input: z.infer<typeof scheduleSchema>, ip?: string | null) {
  const app = await loadApplication(input.applicationId);
  if (input.kind === "Technical" && app.stage !== "Technical") throw new ApiError(409, `Technical interviews are scheduled in the Technical stage (current stage: ${app.stage}).`);
  if (input.kind === "HR" && app.stage !== "HR Round") throw new ApiError(409, `HR interviews are scheduled in the HR Round (current stage: ${app.stage}).`);
  assertSlot(input.date, input.time, input.duration);
  const host = await resolveHost(user, input.kind, input.interviewerId);
  const plan = await linkPlan(input.platform, input.meetingLink);
  const pid = plan.pid;
  const startsAt = zonedToUtc(input.date, input.time, TZ);
  const endsAt = new Date(startsAt.getTime() + input.duration * 60_000);

  // Check before calling the provider so a taken slot doesn't create (and then delete) a meeting.
  const open = await prisma.interview.findFirst({ where: { applicationId: app.id, kind: input.kind, status: "Scheduled" }, select: { id: true } });
  if (open) throw new ApiError(409, `A ${input.kind.toLowerCase()} interview is already scheduled for this application. Reschedule or cancel it instead.`);
  await assertFree(prisma, host, app.candidateId, startsAt, endsAt);

  // AUTO: the provider creates the meeting; on failure nothing is saved and nobody is emailed.
  // MANUAL: no API call, the validated pasted URL is used as is.
  let meeting: { meetingId: string | null; eventId: string | null; joinUrl: string };
  if (plan.source === "MANUAL") meeting = { meetingId: null, eventId: null, joinUrl: plan.url };
  else try {
    const created = await createMeeting(pid, plan.secrets, meetingSpec({ round: input.round, candidate: app.candidate.name, job: app.job.title, host: host.name }, startsAt, endsAt));
    meeting = { ...created, joinUrl: assertJoinUrl(input.platform, created.joinUrl) };
  } catch (e) {
    log.warn("meeting creation failed", { provider: pid, applicationId: app.id, err: e instanceof Error ? e.message : String(e) });
    await audit(prisma, user, "Meeting creation failed", `${app.candidate.name} · ${PROVIDER_LABEL[pid]}: ${e instanceof Error ? e.message : "unknown error"}`.slice(0, 500), { candidateId: app.candidateId, applicationId: app.id, ip });
    throw meetingFailed(pid, e, "scheduled");
  }

  let id: string;
  try {
    id = await transaction(async (tx) => {
      // Re-validated inside the transaction (plus the exclusion constraint) in case someone booked meanwhile.
      const open = await tx.interview.findFirst({ where: { applicationId: app.id, kind: input.kind, status: "Scheduled" }, select: { id: true } });
      if (open) throw new ApiError(409, `A ${input.kind.toLowerCase()} interview is already scheduled for this application. Reschedule or cancel it instead.`);
      await assertFree(tx, host, app.candidateId, startsAt, endsAt);
      const iv = await tx.interview.create({
        data: {
          applicationId: app.id,
          ...(input.kind === "HR" ? { hostUserId: user.id } : { interviewerId: host.key }),
          kind: input.kind,
          round: input.round,
          startsAt,
          endsAt,
          timezone: TZ,
          duration: input.duration,
          mode: "Video",
          provider: input.platform,
          meetingLink: meeting.joinUrl,
          meetingSource: plan.source === "AUTO_GENERATED" ? pid : "manual",
          providerMeetingId: meeting.meetingId,
          providerEventId: meeting.eventId,
          meetingStatus: plan.source === "AUTO_GENERATED" ? "created" : "none",
          recommendationScore: input.recommendationScore ?? null,
        },
      });
      const note = `${input.round} scheduled with ${host.name} on ${input.date} ${input.time}–${fromMin(toMin(input.time) + input.duration)} (${input.platform}, ${plan.source === "AUTO_GENERATED" ? "link auto-generated" : "manual link"})`;
      await tx.stageEvent.create({ data: { applicationId: app.id, stage: app.stage, note, actor: user.name } });
      if (app.status === "On Hold") await tx.application.update({ where: { id: app.id }, data: { status: "In Progress" } });
      await audit(tx, user, "Scheduled interview", `${app.candidate.name} · ${note}`, { candidateId: app.candidateId, applicationId: app.id, ip });
      return iv.id;
    });
  } catch (e) {
    // The booking didn't persist: remove the meeting we just created so it isn't left orphaned.
    if (plan.source === "AUTO_GENERATED") {
      const undo = await cancelMeeting(pid, { meetingId: meeting.meetingId, eventId: meeting.eventId });
      if (!undo.ok) log.warn("orphaned provider meeting", { provider: pid, meetingId: meeting.meetingId, err: undo.error });
    }
    if (isOverlapViolation(e)) throw overlapError(host.name);
    throw e;
  }
  const row = await prisma.interview.findUniqueOrThrow({ where: { id }, include: ivInclude });
  const emails = await notifyParties(user, row, "scheduled", { ip });
  return { interview: toInterview(row), emails };
}

async function loadScheduled(id: string) {
  const row = await prisma.interview.findUnique({ where: { id }, include: ivInclude });
  if (!row) throw new ApiError(404, "Interview not found");
  if (row.status !== "Scheduled") throw new ApiError(409, `Only scheduled interviews can be changed (this one is ${row.status.toLowerCase()}).`);
  return row;
}

const hostOf = (row: IvRow): Host =>
  row.interviewerId ? interviewerHost(row.interviewerId, row.interviewer?.name ?? "The interviewer") : { key: HR_HOST, name: row.hostUser?.name ?? "HR", where: { hostUserId: row.hostUserId } };

/** Provider meeting stored on the interview, if it was created through a provider API. */
const meetingOf = (row: IvRow) =>
  isProviderIdLike(row.meetingSource) && (row.providerMeetingId || row.providerEventId) ? { pid: row.meetingSource, ids: { meetingId: row.providerMeetingId, eventId: row.providerEventId } } : null;

export async function rescheduleInterview(user: SessionUser, id: string, input: z.infer<typeof rescheduleSchema>, ip?: string | null) {
  const row = await loadScheduled(id);
  assertSlot(input.date, input.time, input.duration);
  const host = hostOf(row);
  const platform = (input.platform ?? row.provider) as Platform;
  // A manual link already on this interview (same platform) can be kept when the provider is still not connected.
  const plan = await linkPlan(platform, input.meetingLink, row.meetingSource === "manual" && row.provider === platform ? row.meetingLink : null);
  const pid = plan.pid;
  const startsAt = zonedToUtc(input.date, input.time, TZ);
  const endsAt = new Date(startsAt.getTime() + input.duration * 60_000);
  const old = toInterview(row);
  const previous = `${old.date} ${old.time}`;
  await assertFree(prisma, host, row.application.candidateId, startsAt, endsAt, id);

  // Same provider → move the existing meeting; otherwise (new provider, or a legacy pasted link) create one.
  const existing = meetingOf(row);
  const spec = (s: Date, e: Date) => meetingSpec({ round: row.round, candidate: row.application.candidate.name, job: row.application.job.title, host: host.name }, s, e);
  let meeting: { meetingId: string | null; eventId: string | null; joinUrl: string; created: boolean };
  const secrets = plan.source === "AUTO_GENERATED" ? plan.secrets : null;
  if (!secrets) meeting = { meetingId: null, eventId: null, joinUrl: (plan as { url: string }).url, created: false };
  else try {
    if (existing && existing.pid === pid) {
      const r = await updateMeeting(pid, secrets, existing.ids, spec(startsAt, endsAt));
      meeting = { meetingId: r.meetingId ?? existing.ids.meetingId, eventId: existing.ids.eventId, joinUrl: assertJoinUrl(platform, r.joinUrl ?? row.meetingLink), created: false };
    } else {
      const r = await createMeeting(pid, secrets, spec(startsAt, endsAt));
      meeting = { ...r, joinUrl: assertJoinUrl(platform, r.joinUrl), created: true };
    }
  } catch (e) {
    log.warn("meeting update failed", { provider: pid, interviewId: id, err: e instanceof Error ? e.message : String(e) });
    throw meetingFailed(pid, e, "rescheduled");
  }

  try {
    await transaction(async (tx) => {
      await assertFree(tx, host, row.application.candidateId, startsAt, endsAt, id);
      // Conditional on the status so a concurrent cancel isn't overwritten.
      const res = await tx.interview.updateMany({
        where: { id, status: "Scheduled" },
        data: {
          startsAt,
          endsAt,
          duration: input.duration,
          provider: platform,
          meetingLink: meeting.joinUrl,
          meetingSource: secrets ? pid : "manual",
          providerMeetingId: meeting.meetingId,
          providerEventId: meeting.eventId,
          meetingStatus: !secrets ? "none" : meeting.created ? "created" : "updated",
          rescheduledFrom: previous,
        },
      });
      if (res.count === 0) throw new ApiError(409, "The interview changed in the meantime — reload and try again.");
      const note = `${row.round} rescheduled from ${previous} to ${input.date} ${input.time} with ${host.name}${platform !== row.provider ? ` (now on ${platform})` : ""}`;
      await tx.stageEvent.create({ data: { applicationId: row.applicationId, stage: (await tx.application.findUniqueOrThrow({ where: { id: row.applicationId }, select: { stage: true } })).stage, note, actor: user.name } });
      await audit(tx, user, "Rescheduled interview", `${row.application.candidate.name} · ${note}`, { candidateId: row.application.candidateId, applicationId: row.applicationId, ip });
    });
  } catch (e) {
    // Undo the provider change so it matches what's saved.
    if (meeting.created) await cancelMeeting(pid, meeting);
    else if (secrets && existing) await updateMeeting(pid, secrets, existing.ids, spec(row.startsAt, row.endsAt)).catch((err) => log.warn("meeting revert failed", { interviewId: id, err: err instanceof Error ? err.message : String(err) }));
    if (isOverlapViolation(e)) throw overlapError(host.name);
    throw e;
  }
  // Moved to a different provider or to a manual link: the old provider meeting is no longer used.
  if (existing && (meeting.created || !secrets)) {
    const r = await cancelMeeting(existing.pid, existing.ids);
    if (!r.ok) log.warn("old provider meeting not removed", { interviewId: id, provider: existing.pid, err: r.error });
  }
  const updated = await prisma.interview.findUniqueOrThrow({ where: { id }, include: ivInclude });
  const emails = await notifyParties(user, updated, "rescheduled", { previous: `${fmtDate(row.startsAt)} · ${fmtTime(row.startsAt, row.endsAt)}`, ip });
  return { interview: toInterview(updated), emails };
}

/** Cancels the interview; the slot is released at once (the overlap constraint only covers scheduled interviews). */
export async function cancelInterview(user: SessionUser, id: string, input: z.infer<typeof cancelSchema>, ip?: string | null) {
  const row = await loadScheduled(id);
  await transaction(async (tx) => {
    const res = await tx.interview.updateMany({ where: { id, status: "Scheduled" }, data: { status: "Cancelled", cancelReason: input.reason } });
    if (res.count === 0) throw new ApiError(409, "The interview changed in the meantime — reload and try again.");
    const app = await tx.application.findUniqueOrThrow({ where: { id: row.applicationId }, select: { stage: true } });
    const note = `${row.round} on ${toInterview(row).date} ${toInterview(row).time} cancelled: ${input.reason}`;
    await tx.stageEvent.create({ data: { applicationId: row.applicationId, stage: app.stage, note, actor: user.name } });
    await audit(tx, user, "Cancelled interview", `${row.application.candidate.name} · ${note}`, { candidateId: row.application.candidateId, applicationId: row.applicationId, ip });
  });
  // The slot is already released; now remove the meeting at the provider. A failure there doesn't undo the cancellation.
  const existing = meetingOf(row);
  let meeting: { cancelled: boolean; error?: string } = { cancelled: !existing };
  if (existing) {
    const r = await cancelMeeting(existing.pid, existing.ids);
    meeting = r.ok ? { cancelled: true } : { cancelled: false, error: r.error };
    await prisma.interview.update({ where: { id }, data: { meetingStatus: r.ok ? "cancelled" : "cancel_failed" } });
    if (!r.ok) await audit(prisma, user, "Provider meeting not cancelled", `${row.application.candidate.name} · ${PROVIDER_LABEL[existing.pid]}: ${r.error}`.slice(0, 500), { candidateId: row.application.candidateId, applicationId: row.applicationId, ip });
  }
  const updated = await prisma.interview.findUniqueOrThrow({ where: { id }, include: ivInclude });
  const emails = await notifyParties(user, updated, "cancelled", { reason: input.reason, ip });
  return { interview: toInterview(updated), emails, meeting };
}

/* --------------------------------- emails --------------------------------- */
const fmtDate = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", day: "2-digit", month: "short", year: "numeric" }).format(d);
const fmtTime = (s: Date, e: Date) => `${utcToZoned(s, TZ).time} – ${utcToZoned(e, TZ).time} ${TZ_LABEL}`;

export type MailOutcome = { sent: true } | { sent: false; error: string };

/** Emails the candidate and the interviewer (or HR host). Each delivery is recorded in the outbox and the audit log. */
async function notifyParties(actor: SessionUser, row: IvRow, event: "scheduled" | "rescheduled" | "cancelled", extra: { previous?: string; reason?: string; ip?: string | null }) {
  const candidate = row.application.candidate;
  const host = row.interviewer ?? row.hostUser;
  const common = {
    event,
    candidateName: candidate.name,
    interviewerName: host?.name ?? "TalentFlow HR",
    jobTitle: row.application.job.title,
    round: row.round,
    date: fmtDate(row.startsAt),
    time: fmtTime(row.startsAt, row.endsAt),
    platform: row.provider,
    link: row.meetingLink ?? "",
    previous: extra.previous,
    reason: extra.reason,
  };
  const send = async (audience: "candidate" | "interviewer", to: { name: string; email: string } | null): Promise<MailOutcome> => {
    if (!to?.email) return { sent: false, error: "No email address on record." };
    const mail = interviewEmail({ ...common, audience, recipientName: to.name });
    let res: Awaited<ReturnType<typeof sendMail>>;
    try {
      res = await sendMail({ to: to.email, subject: mail.subject, text: mail.text, html: mail.html });
    } catch (e) {
      res = { ok: false, error: "Email could not be sent (unexpected error).", transient: true, attempts: 1 };
      log.error("interview email crashed", { interviewId: row.id, err: e instanceof Error ? e.name : "unknown" });
    }
    await transaction(async (tx) => {
      await tx.emailOutbox.create({ data: { to: to.email, subject: mail.subject, text: mail.text, status: res.ok ? "Sent" : "Failed", attempts: res.attempts, lastError: res.ok ? null : res.error, sentAt: res.ok ? new Date() : null } });
      await audit(tx, actor, res.ok ? `Sent interview ${event} email` : `Interview ${event} email failed`, `${audience === "candidate" ? "Candidate" : "Interviewer"} ${to.name} <${to.email}> · ${row.round}${res.ok ? "" : `: ${res.error}`}`, {
        candidateId: row.application.candidateId,
        applicationId: row.applicationId,
        ip: extra.ip,
      });
    });
    return res.ok ? { sent: true } : { sent: false, error: res.error };
  };
  const [c, i] = await Promise.all([send("candidate", candidate), send("interviewer", host)]);
  return { candidate: c, interviewer: i };
}

/* -------------------------------- feedback -------------------------------- */
/** Scorecard by the assigned interviewer. Editable until HR records the final decision. */
export async function submitFeedback(user: SessionUser, interviewId: string, input: z.infer<typeof feedbackSchema>, ip?: string | null) {
  const iv = await prisma.interview.findUnique({ where: { id: interviewId }, include: { application: { include: { candidate: { select: { name: true } } } }, interviewer: { select: { name: true } } } });
  // Another interviewer's interview is reported as missing, so ids can't be probed.
  if (!iv || !iv.interviewerId || (user.role === "interviewer" && iv.interviewerId !== user.interviewerId)) throw new ApiError(404, "Interview not found");
  if (user.role !== "interviewer") throw new ApiError(403, "Only the assigned interviewer can submit this scorecard.");
  if (iv.status === "Cancelled") throw new ApiError(409, "This interview was cancelled.");
  if (iv.startsAt > new Date()) throw new ApiError(409, "Feedback can be submitted once the interview has started.");
  const app = iv.application;
  const overall = Math.round((input.ratings.reduce((a, r) => a + r.score, 0) / input.ratings.length) * 10) / 10;
  const name = iv.interviewer?.name ?? user.name;
  await transaction(async (tx) => {
    const existing = await tx.feedback.findUnique({ where: { interviewId }, select: { id: true } });
    if (existing && (app.decision || app.stage === "Rejected")) throw new ApiError(409, "Feedback is locked after the final decision.");
    const data = { ratings: input.ratings, overall, recommendation: input.recommendation, strengths: input.strengths, weaknesses: input.weaknesses, notes: input.notes };
    if (existing) await tx.feedback.update({ where: { interviewId }, data: { ...data, updatedAt: new Date() } });
    else await tx.feedback.create({ data: { ...data, interviewId, applicationId: app.id, interviewerId: iv.interviewerId!, round: iv.round } });
    await tx.interview.update({ where: { id: interviewId }, data: { status: "Completed", feedback: "Submitted" } });
    const positive = input.recommendation === "Hire" || input.recommendation === "Strong Hire";
    if (!existing && app.stage === "Technical") {
      const note = `Technical feedback: ${input.recommendation} (${overall}/5)${positive ? "" : " — awaiting HR decision"}`;
      const res = await tx.application.updateMany({ where: { id: app.id, stage: "Technical" }, data: positive ? { stage: "HR Round", status: statusForStage("HR Round") } : { status: "On Hold" } });
      if (res.count) await tx.stageEvent.create({ data: { applicationId: app.id, stage: positive ? "HR Round" : "Technical", note, actor: name } });
    }
    await audit(tx, user, existing ? "Updated feedback" : "Submitted feedback", `${app.candidate.name} · ${iv.round} (${input.recommendation}, ${overall}/5)`, { candidateId: app.candidateId, applicationId: app.id, ip });
  });
  return { ok: true as const };
}

/* ---------------------------- interviewer self-service ---------------------------- */
export async function updateMyInterviewer(user: SessionUser, patch: z.infer<typeof myInterviewerSchema>, ip?: string | null) {
  if (user.role !== "interviewer" || !user.interviewerId) throw new ApiError(403, "Only interviewers have an interviewer profile.");
  const r = await prisma.interviewer.update({ where: { id: user.interviewerId }, data: patch });
  await audit(prisma, user, patch.availability ? "Updated availability" : "Updated interviewer profile", r.name, { ip });
  return toInterviewerProfile(r);
}
