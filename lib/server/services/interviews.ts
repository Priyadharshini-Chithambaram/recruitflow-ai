import "server-only";
import { departmentNamesFor, HR_DEPARTMENT } from "@/lib/departments";
import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import type { z } from "zod";
import type { Feedback as FeedbackDTO, FinalDecision, HrEvaluation, Interview as InterviewDTO } from "@/lib/mock/types";
import {
  addDays,
  checkHostSlot,
  freeTimesOn,
  isWorkingDay,
  rankInterviewers,
  SCHEDULING_TZ,
  SCHEDULING_TZ_LABEL,
  SEARCH_WORKING_DAYS,
  searchSlot,
  slotGrid,
  slotInstant,
  slotRuleError,
  todayIn,
  weekStartOf,
  type Booking,
  type RankedInterviewer,
  type SearchHost,
} from "@/lib/scheduling";
import {
  customLinkError,
  isManualProvider,
  isPositiveRecommendation,
  manualLinkError,
  overallScore,
  PROVIDER_LABEL,
  providerIdOf,
  RECOMMENDATIONS,
  SCORECARD_CRITERIA,
  type AvailabilityQuery,
  type HrAssignment,
  type CancelDTO,
  type FeedbackDTO as FeedbackInput,
  type interviewListQuerySchema,
  type ProviderId,
  type RescheduleDTO,
  type ScheduleDTO,
} from "@/lib/validation/interview";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import { log } from "../logger";
import { ProviderError, type MeetingSpec } from "../meetings/providers";
import type { SessionUser } from "../session";
import { utcToZoned, zonedToUtc } from "../time";
import { interviewEmail } from "../email-templates";
import { stamp, toApplication } from "./candidates";
import { accountStatusOf, getMyInterviewer, listInterviewers } from "./interviewers";
import { connectedProvider, flagProviderError, providerForExisting } from "./meeting-providers";
import { deliverEmail, fmtDay, type MailOutcome } from "./outbox";

type Db = Prisma.TransactionClient;
const TZ = SCHEDULING_TZ;

/* ------------------------------------------------------------------ */
/* Mapping                                                              */
/* ------------------------------------------------------------------ */
export const ivInclude = {
  interviewer: { select: { id: true, name: true, email: true } },
  hostUser: { select: { id: true, name: true, email: true, role: true } },
  responsibleUser: { select: { id: true, name: true, email: true } },
  createdBy: { select: { id: true, name: true, email: true } },
  candidate: { select: { id: true, name: true, email: true } },
  application: { select: { id: true, stage: true, status: true, job: { select: { id: true, title: true } } } },
} satisfies Prisma.InterviewInclude;
type IvRow = Prisma.InterviewGetPayload<{ include: typeof ivInclude }>;

const isProvider = (s: string): s is ProviderId => s === "google" || s === "zoom" || s === "teams";
/**
 * The provider that owns this interview's meeting, if any. Only meetings this app created (a stored
 * provider id) are managed; older rows may carry a provider source with a link but no meeting to update.
 */
const managedProvider = (r: { meetingSource: string; providerMeetingId: string | null; providerEventId: string | null }): ProviderId | null =>
  isProvider(r.meetingSource) && (r.providerMeetingId || r.providerEventId) ? r.meetingSource : null;
const hostName = (r: IvRow) => r.interviewer?.name ?? r.hostUser?.name ?? "";

/**
 * The HR user who owns the hiring decision for an HR interview: the stored responsible user, or for rows
 * created before that column existed the scheduler, then the host. Technical interviews have none.
 */
export function responsibleOf(r: { kind: string; responsibleUserId: string | null; createdById: string | null; hostUserId: string | null }): string | null {
  if (r.kind !== "HR") return null;
  return r.responsibleUserId ?? r.createdById ?? r.hostUserId ?? null;
}
const responsibleUserOf = (r: IvRow) => {
  const id = responsibleOf(r);
  return id ? ([r.responsibleUser, r.createdBy, r.hostUser].find((u) => u?.id === id) ?? null) : null;
};

/**
 * HR interviews can be changed (rescheduled, cancelled) by the responsible HR, the assigned host or an
 * admin; only the responsible HR or an admin can hand them to someone else. Technical interviews: any HR.
 */
function assertCanManage(user: SessionUser, r: IvRow, action: "change" | "reassign") {
  if (r.kind !== "HR" || user.role === "admin") return;
  const responsible = responsibleOf(r);
  const ok = action === "reassign" ? user.id === responsible : user.id === responsible || user.id === r.hostUserId;
  if (!ok) throw new ApiError(403, action === "reassign" ? "Only the HR responsible for this interview (or an admin) can reassign it." : "Only the HR responsible for this interview, its interviewer or an admin can change it.");
}

export function toInterviewDTO(r: IvRow): InterviewDTO {
  const z = utcToZoned(r.startsAt, r.timezone);
  return {
    id: r.id,
    applicationId: r.applicationId,
    candidateId: r.candidateId,
    interviewerId: r.interviewerId ?? `hr:${r.hostUserId}`,
    interviewer: hostName(r),
    kind: r.kind as InterviewDTO["kind"],
    round: r.round,
    date: z.date,
    time: z.time,
    duration: r.duration,
    mode: r.mode as InterviewDTO["mode"],
    provider: r.provider as InterviewDTO["provider"],
    meetingLink: r.meetingLink ?? undefined,
    status: r.status as InterviewDTO["status"],
    feedback: r.feedback as InterviewDTO["feedback"],
    recommendationScore: r.recommendationScore ?? undefined,
    rescheduledFrom: r.rescheduledFrom ?? undefined,
    cancelReason: r.cancelReason ?? undefined,
    createdAt: stamp(r.createdAt),
    startsAt: r.startsAt.toISOString(),
    endsAt: r.endsAt.toISOString(),
    timezone: r.timezone,
    // legacy rows with a provider source but no provider meeting behave like a manual link
    meetingSource: (managedProvider(r) ?? (r.meetingSource === "none" ? "none" : "manual")) as InterviewDTO["meetingSource"],
    meetingStatus: r.meetingStatus as InterviewDTO["meetingStatus"],
    hostUserId: r.hostUserId,
    responsibleUserId: responsibleOf(r),
    responsibleName: responsibleUserOf(r)?.name,
    scheduledBy: r.createdBy?.name,
    notes: r.notes || undefined,
  };
}

const fbInclude = { interviewer: { select: { name: true } }, application: { select: { candidateId: true } } } satisfies Prisma.FeedbackInclude;
type FbRow = Prisma.FeedbackGetPayload<{ include: typeof fbInclude }>;
export const toFeedbackDTO = (f: FbRow): FeedbackDTO => ({
  id: f.id,
  interviewId: f.interviewId,
  applicationId: f.applicationId,
  candidateId: f.application.candidateId,
  interviewerId: f.interviewerId,
  interviewer: f.interviewer.name,
  round: f.round,
  ratings: f.ratings as FeedbackDTO["ratings"],
  overall: f.overall,
  recommendation: f.recommendation as FeedbackDTO["recommendation"],
  strengths: f.strengths,
  weaknesses: f.weaknesses,
  notes: f.notes,
  submittedAt: stamp(f.submittedAt),
  updatedAt: f.updatedAt ? stamp(f.updatedAt) : undefined,
});

export const whenOf = (s: Date, e: Date, tz = TZ) => `${fmtDay(s, tz)} · ${utcToZoned(s, tz).time} – ${utcToZoned(e, tz).time} ${tz === TZ ? SCHEDULING_TZ_LABEL : tz}`;

/* ------------------------------------------------------------------ */
/* Reads                                                                */
/* ------------------------------------------------------------------ */
/** Store hydration: HR sees everything; an interviewer sees only their own profile, interviews and feedback. */
export async function interviewWorkspace(user: SessionUser) {
  if (user.role === "interviewer") {
    const id = user.interviewerId;
    if (!id) return { interviewers: [], interviews: [], feedbacks: [] };
    const [me, ivs, fbs] = await Promise.all([
      getMyInterviewer(user).catch(() => null),
      prisma.interview.findMany({ where: personWhere(user.id, id), include: ivInclude, orderBy: { startsAt: "asc" } }),
      prisma.feedback.findMany({ where: { interviewerId: id }, include: fbInclude, orderBy: { submittedAt: "desc" } }),
    ]);
    return { interviewers: me ? [me] : [], interviews: ivs.map(toInterviewDTO), feedbacks: fbs.map(toFeedbackDTO) };
  }
  const [interviewers, ivs, fbs] = await Promise.all([
    listInterviewers(),
    prisma.interview.findMany({ include: ivInclude, orderBy: { startsAt: "asc" } }),
    prisma.feedback.findMany({ include: fbInclude, orderBy: { submittedAt: "desc" } }),
  ]);
  return { interviewers, interviews: ivs.map(toInterviewDTO), feedbacks: fbs.map(toFeedbackDTO) };
}

export async function listInterviews(user: SessionUser, f: z.infer<typeof interviewListQuerySchema>) {
  const where: Prisma.InterviewWhereInput = {
    ...(f.status && { status: f.status }),
    ...(f.applicationId && { applicationId: f.applicationId }),
    ...(f.interviewerId && (f.interviewerId.startsWith("hr:") ? { hostUserId: f.interviewerId.slice(3) } : { interviewerId: f.interviewerId })),
    ...(f.kind && { kind: f.kind }),
    ...(f.assigned === "me" && { hostUserId: user.id }),
    ...((f.from || f.to) && { startsAt: { ...(f.from && { gte: zonedToUtc(f.from, "00:00", TZ) }), ...(f.to && { lt: zonedToUtc(addDays(f.to, 1), "00:00", TZ) }) } }),
  };
  const scoped: Prisma.InterviewWhereInput = user.role === "interviewer" ? { AND: [where, personWhere(user.id, user.interviewerId)] } : where;
  const rows = await prisma.interview.findMany({ where: scoped, include: ivInclude, orderBy: { startsAt: "asc" }, take: 500 });
  return rows.map(toInterviewDTO);
}

/** An interviewer may only read interviews they conduct (others look like they don't exist). */
async function loadVisible(user: SessionUser, id: string) {
  const row = await prisma.interview.findUnique({ where: { id }, include: ivInclude });
  const mine = !!row && ((!!user.interviewerId && row.interviewerId === user.interviewerId) || row.hostUserId === user.id);
  if (!row || (user.role === "interviewer" && !mine)) throw new ApiError(404, "Interview not found");
  return row;
}

export async function getInterview(user: SessionUser, id: string) {
  const row = await loadVisible(user, id);
  const staff = user.role !== "interviewer";
  // an interviewer hosting an HR interview sees the stage and their own HR evaluation (not the decision)
  const hostsHr = !staff && row.kind === "HR" && row.hostUserId === user.id;
  const [events, feedback, emails, appExtra] = await Promise.all([
    prisma.interviewEvent.findMany({ where: { interviewId: id }, orderBy: { at: "asc" } }),
    prisma.feedback.findUnique({ where: { interviewId: id }, include: fbInclude }),
    user.role === "interviewer" ? Promise.resolve([]) : prisma.emailOutbox.findMany({ where: { interviewId: id }, orderBy: { createdAt: "desc" }, take: 30, select: { to: true, subject: true, status: true, lastError: true, createdAt: true, kind: true } }),
    staff || hostsHr ? prisma.application.findUnique({ where: { id: row.applicationId }, select: { hrEvaluation: true, decision: true } }) : Promise.resolve(null),
  ]);
  return {
    interview: toInterviewDTO(row),
    candidate: { id: row.candidate.id, name: row.candidate.name, ...(user.role !== "interviewer" && { email: row.candidate.email }) },
    job: row.application.job,
    application: {
      id: row.application.id,
      stage: row.application.stage,
      status: row.application.status,
      // HR evaluation and decision are internal: staff only
      ...(staff && { hrEvaluation: (appExtra?.hrEvaluation ?? null) as HrEvaluation | null, decision: (appExtra?.decision ?? null) as FinalDecision | null }),
      ...(hostsHr && { hrEvaluation: ((appExtra?.hrEvaluation as HrEvaluation | null)?.interviewId === row.id ? appExtra?.hrEvaluation : null) as HrEvaluation | null }),
    },
    events: events.map((e) => ({ at: stamp(e.at), action: e.action, actor: e.actor, note: e.note, from: e.fromStartsAt ? stamp(e.fromStartsAt) : null, to: e.toStartsAt ? stamp(e.toStartsAt) : null })),
    feedback: feedback ? toFeedbackDTO(feedback) : null,
    emails: emails.map((m) => ({ to: m.to, subject: m.subject, status: m.status, error: m.lastError, at: stamp(m.createdAt), kind: m.kind })),
    scorecard: scorecardState(row, !!feedback),
  };
}

function scorecardState(row: { kind: string; status: string; feedback: string; startsAt: Date; timezone: string }, hasFeedback: boolean) {
  const now = Date.now();
  const reason =
    row.kind !== "Technical"
      ? "HR interviews are evaluated with the HR interview feedback form."
      : row.status === "Cancelled"
        ? "This interview was cancelled, so feedback can't be submitted."
        : hasFeedback || row.feedback === "Submitted"
          ? "Feedback has already been submitted for this interview."
          : row.startsAt.getTime() > now
            ? `The scorecard opens when the interview starts (${whenOf(row.startsAt, row.startsAt, row.timezone).split(" – ")[0]}).`
            : null;
  return { criteria: SCORECARD_CRITERIA, recommendations: RECOMMENDATIONS, canSubmit: !reason, reason, opensAt: row.startsAt.toISOString() };
}

export async function getScorecard(user: SessionUser, id: string) {
  const row = await loadVisible(user, id);
  const fb = await prisma.feedback.findUnique({ where: { interviewId: id }, include: fbInclude });
  return { ...scorecardState(row, !!fb), feedback: fb ? toFeedbackDTO(fb) : null };
}

/* ------------------------------------------------------------------ */
/* Ranking and availability                                             */
/* ------------------------------------------------------------------ */
const appInclude = { candidate: { select: { id: true, name: true, email: true, skills: true, experience: true } }, job: { select: { id: true, title: true, skills: true, department: true } } } satisfies Prisma.ApplicationInclude;
type AppRow = Prisma.ApplicationGetPayload<{ include: typeof appInclude }>;

async function loadApplication(db: Db, id: string) {
  const app = await db.application.findUnique({ where: { id }, include: appInclude });
  if (!app) throw new ApiError(404, "Application not found");
  return app;
}

async function bookingsWhere(db: Db, where: Prisma.InterviewWhereInput, from: Date, to: Date, excludeId?: string) {
  const rows = await db.interview.findMany({
    where: { ...where, status: { not: "Cancelled" }, startsAt: { lt: to }, endsAt: { gt: from }, ...(excludeId && { id: { not: excludeId } }) },
    select: { interviewerId: true, hostUserId: true, startsAt: true, endsAt: true },
  });
  return rows.map((r) => ({ interviewerId: r.interviewerId, hostUserId: r.hostUserId, b: { start: r.startsAt.getTime(), end: r.endsAt.getTime(), date: utcToZoned(r.startsAt, TZ).date } satisfies Booking }));
}

/** Search window: whole weeks (for the weekly cap) from the first to the last searched working day. */
function windowFor(startDate: string) {
  let last = startDate;
  for (let d = startDate, n = 0; n < SEARCH_WORKING_DAYS; d = addDays(d, 1)) if (isWorkingDay(d)) (n++, (last = d));
  return { from: zonedToUtc(weekStartOf(startDate), "00:00", TZ), to: zonedToUtc(addDays(weekStartOf(last), 7), "00:00", TZ) };
}

type IvProfile = Prisma.InterviewerGetPayload<{ include: { user: { select: { id: true; active: true; activatedAt: true } } } }>;
const rankable = (iv: IvProfile) => ({
  id: iv.id,
  name: iv.name,
  title: iv.title,
  skills: iv.skills,
  domains: iv.domains,
  experienceYears: iv.experienceYears,
  maxPerWeek: iv.maxPerWeek,
  availability: iv.availability,
  accountActive: accountStatusOf(iv.user) === "Active",
  accountStatus: accountStatusOf(iv.user),
});
const rankCtx = (app: AppRow) => ({ jobSkills: app.job.skills, candidateSkills: app.candidate.skills, candidateExperience: app.candidate.experience, department: app.job.department });

/** Ranked interviewers for an application, with loads counted for the week of `date`. */
async function rankFor(db: Db, app: AppRow, date: string, from: Date, to: Date, excludeId?: string) {
  const ivs = await db.interviewer.findMany({ include: { user: { select: { id: true, active: true, activatedAt: true } } } });
  // HR interviews an interviewer hosts (HR-department interviewers) also block their calendar
  const ivOfUser = new Map(ivs.filter((i) => i.user).map((i) => [i.user!.id, i.id]));
  const books = await bookingsWhere(db, { OR: [{ interviewerId: { in: ivs.map((i) => i.id) } }, { hostUserId: { in: [...ivOfUser.keys()] } }] }, from, to, excludeId);
  const byIv = new Map<string, Booking[]>();
  for (const x of books) {
    const ivId = x.interviewerId ?? (x.hostUserId ? ivOfUser.get(x.hostUserId) : undefined);
    if (ivId) byIv.set(ivId, [...(byIv.get(ivId) ?? []), x.b]);
  }
  const wk = weekStartOf(date);
  const ranked = rankInterviewers(rankCtx(app), ivs.map(rankable), (id) => (byIv.get(id) ?? []).filter((b) => weekStartOf(b.date) === wk).length);
  const hostOf = (id: string): SearchHost => {
    const iv = ivs.find((x) => x.id === id)!;
    return { id, availability: iv.availability, maxPerWeek: iv.maxPerWeek, bookings: byIv.get(id) ?? [] };
  };
  return { ranked, hostOf, profiles: ivs };
}

export async function rankForApplication(applicationId: string, date?: string) {
  const app = await loadApplication(prisma, applicationId);
  const d = date ?? todayIn();
  const { from, to } = windowFor(d);
  const { ranked } = await rankFor(prisma, app, d, from, to);
  return { applicationId, candidate: { id: app.candidate.id, name: app.candidate.name, skills: app.candidate.skills, experience: app.candidate.experience }, job: app.job, ranked };
}

const HR_PREFIX = "hr:";

export async function findAvailability(user: SessionUser, q0: Omit<AvailabilityQuery, "assignment"> & { assignment?: HrAssignment }) {
  const q = { ...q0, assignment: q0.assignment ?? "self" };
  const app = await loadApplication(prisma, q.applicationId);
  const now = new Date();
  const today = todayIn(now);
  const start = q.date < today ? today : q.date;
  const { from, to } = windowFor(start);
  const candidateBusy = (await bookingsWhere(prisma, { candidateId: app.candidateId }, from, to, q.excludeInterviewId)).map((x) => x.b);

  let ranked: (RankedInterviewer & { atRequested: { free: boolean; message?: string } })[] = [];
  let hosts: SearchHost[];
  const names = new Map<string, string>();
  if (q.kind === "HR") {
    const target: Host & { kind: "hr" } = q.assignment === "other" ? await hrHost(prisma, q.hostUserId, user) : { kind: "hr", id: user.id, name: user.name, email: user.email, interviewerId: user.interviewerId };
    const own = (await bookingsWhere(prisma, hostWhere(target), from, to, q.excludeInterviewId)).map((x) => x.b);
    hosts = [{ id: `${HR_PREFIX}${target.id}`, availability: [], maxPerWeek: null, bookings: own }];
    names.set(hosts[0].id, target.name);
    if (q.assignment === "self") {
      // Assign to myself: every working-hour slot of the chosen day, no suggestions or search.
      const requestedProblem = slotRuleError(q.date, q.time, q.duration, now);
      const at = checkHostSlot(hosts[0], candidateBusy, q.date, q.time, q.duration, now);
      return {
        mode: "self" as const,
        host: { id: target.id, name: target.name },
        requested: { date: q.date, time: q.time, duration: q.duration, problem: requestedProblem, free: at.ok, message: at.ok ? undefined : at.message },
        suggestion: null,
        alsoFree: [],
        otherTimes: [],
        ranked: [],
        slots: slotGrid(hosts[0], candidateBusy, q.date, q.duration, now),
        searchedWorkingDays: 0,
      };
    }
  } else {
    const r = await rankFor(prisma, app, q.date, from, to, q.excludeInterviewId);
    ranked = r.ranked.map((x) => {
      if (!x.eligible) return { ...x, atRequested: { free: false, message: x.ineligibleReason } };
      const c = checkHostSlot(r.hostOf(x.id), candidateBusy, q.date, q.time, q.duration, now);
      return { ...x, atRequested: c.ok ? { free: true } : { free: false, message: c.message } };
    });
    let eligible = ranked.filter((x) => x.eligible);
    if (q.interviewerId) {
      const pick = ranked.find((x) => x.id === q.interviewerId);
      if (!pick) throw new ApiError(404, "Interviewer not found");
      if (!pick.eligible) throw new ApiError(422, `${pick.name} can't interview this candidate: ${pick.ineligibleReason}.`);
      eligible = [pick];
    }
    if (!eligible.length) {
      throw new ApiError(422, "No suitable interviewer: none is active with matching skills and at least the candidate's experience. Add or activate an interviewer with these skills.", { ranked });
    }
    hosts = eligible.map((x) => r.hostOf(x.id));
    for (const x of ranked) names.set(x.id, x.name);
  }

  const requestedProblem = slotRuleError(q.date, q.time, q.duration, now);
  const s = searchSlot({ hosts, candidateBusy, date: q.date, time: q.time, durationMin: q.duration, now });
  if (!s) {
    throw new ApiError(422, `No ${q.kind === "HR" ? `free time in ${names.get(hosts[0]!.id) ?? "the HR interviewer"}'s calendar` : "suitable interviewer is available"} within the next ${SEARCH_WORKING_DAYS} working days (Mon–Fri, 09:00–18:00 ${SCHEDULING_TZ_LABEL}). Try a shorter duration, ${q.kind === "HR" ? "" : "add interviewers, "}or free up existing bookings.`, { ranked });
  }
  const note = s.exact
    ? "The requested time is available."
    : requestedProblem
      ? `${requestedProblem} Suggesting the nearest valid slot.`
      : s.sameDay
        ? `${q.kind === "HR" ? `${names.get(s.hostId)} isn't` : "No suitable interviewer is"} free at the requested time; suggesting the nearest free time that day.`
        : `${q.kind === "HR" ? `${names.get(s.hostId)} isn't` : "No suitable interviewer is"} free on ${q.date}${isWorkingDay(q.date) ? "" : " (not a working day)"}; suggesting the next available working day.`;
  const host = hosts.find((h) => h.id === s.hostId)!;
  const { startsAt, endsAt } = slotInstant(s.date, s.time, q.duration);
  return {
    mode: q.kind === "HR" ? ("other" as const) : ("technical" as const),
    host: q.kind === "HR" ? { id: s.hostId.slice(HR_PREFIX.length), name: names.get(s.hostId) ?? "" } : null,
    requested: { date: q.date, time: q.time, duration: q.duration, problem: requestedProblem },
    suggestion: {
      interviewerId: s.hostId.startsWith(HR_PREFIX) ? null : s.hostId,
      interviewerName: names.get(s.hostId) ?? "",
      date: s.date,
      time: s.time,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      exact: s.exact,
      sameDay: s.sameDay,
      note,
    },
    /** other eligible interviewers free at the suggested time, in rank order */
    alsoFree: hosts.filter((h) => h.id !== s.hostId && checkHostSlot(h, candidateBusy, s.date, s.time, q.duration, now).ok).map((h) => ({ interviewerId: h.id, name: names.get(h.id) ?? "" })),
    /** other free start times that day for the suggested interviewer */
    otherTimes: freeTimesOn(host, candidateBusy, s.date, q.duration, now).filter((t) => t !== s.time),
    /** HR: the whole suggested day, so another valid slot can be picked manually */
    slots: q.kind === "HR" ? slotGrid(host, candidateBusy, s.date, q.duration, now) : undefined,
    ranked,
    searchedWorkingDays: SEARCH_WORKING_DAYS,
  };
}

/* ------------------------------------------------------------------ */
/* Booking guards                                                       */
/* ------------------------------------------------------------------ */
/**
 * `userId` / `interviewerId`: the same person's other identity. An interviewer in the HR department can
 * host HR interviews (by user id) and technical ones (by interviewer id); both count as their bookings.
 */
type Host =
  | { kind: "interviewer"; id: string; name: string; email: string; availability: string[]; maxPerWeek: number; userId?: string | null }
  | { kind: "hr"; id: string; name: string; email: string; interviewerId?: string | null };
/** Advisory-lock keys for a host: both identities, so HR and technical bookings of one person serialise. */
const hostKeys = (h: Host) => (h.kind === "hr" ? [`hr:${h.id}`, ...(h.interviewerId ? [`iv:${h.interviewerId}`] : [])] : [`iv:${h.id}`, ...(h.userId ? [`hr:${h.userId}`] : [])]);
const personWhere = (userId: string | null | undefined, interviewerId: string | null | undefined): Prisma.InterviewWhereInput => {
  const or: Prisma.InterviewWhereInput[] = [...(userId ? [{ hostUserId: userId }] : []), ...(interviewerId ? [{ interviewerId }] : [])];
  return or.length === 1 ? or[0] : { OR: or };
};
const hostWhere = (h: Host): Prisma.InterviewWhereInput => (h.kind === "hr" ? personWhere(h.id, h.interviewerId) : personWhere(h.userId, h.id));

/** Serialise bookings per interviewer and per candidate for this transaction (keys sorted: no deadlocks). */
async function lockKeys(tx: Db, keys: string[]) {
  for (const k of [...new Set(keys)].sort()) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${k}))`;
}

/** Full availability check against current data (call inside the booking transaction after lockKeys). */
async function assertSlotFree(db: Db, host: Host, candidateId: string, date: string, time: string, duration: number, excludeId?: string) {
  const { from, to } = { from: zonedToUtc(weekStartOf(date), "00:00", TZ), to: zonedToUtc(addDays(weekStartOf(date), 7), "00:00", TZ) };
  const [own, cand] = await Promise.all([bookingsWhere(db, hostWhere(host), from, to, excludeId), bookingsWhere(db, { candidateId }, from, to, excludeId)]);
  const sh: SearchHost = host.kind === "hr" ? { id: host.id, availability: [], maxPerWeek: null, bookings: own.map((x) => x.b) } : { id: host.id, availability: host.availability, maxPerWeek: host.maxPerWeek, bookings: own.map((x) => x.b) };
  const c = checkHostSlot(sh, cand.map((x) => x.b), date, time, duration);
  if (!c.ok) throw new ApiError(c.reason === "rules" ? 422 : 409, c.reason === "busy" ? `${host.name} already has an interview at that time. Pick another slot.` : c.reason === "rules" ? c.message : `${c.reason === "candidate" ? c.message : `${host.name}: ${c.message}`} Pick another slot.`);
}

const isOpenDuplicate = (e: unknown) => (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") || /Interview_one_open_per_kind/.test(e instanceof Error ? e.message : String(e));
const isOverlapViolation = (e: unknown) => /interview_(host_|candidate_)?no_overlap|exclusion constraint/i.test(e instanceof Error ? e.message : String(e));

/** Technical host: must exist and still be eligible for this application. */
async function technicalHost(db: Db, app: AppRow, interviewerId: string | undefined, date: string, excludeId?: string): Promise<Host & { score: number }> {
  if (!interviewerId) throw new ApiError(400, "Choose an interviewer for the technical interview.");
  const { from, to } = windowFor(date);
  const { ranked, profiles } = await rankFor(db, app, date, from, to, excludeId);
  const r = ranked.find((x) => x.id === interviewerId);
  const p = profiles.find((x) => x.id === interviewerId);
  if (!r || !p) throw new ApiError(404, "Interviewer not found");
  if (!r.eligible) throw new ApiError(409, `${r.name} can't interview this candidate: ${r.ineligibleReason}.`);
  return { kind: "interviewer", id: p.id, name: p.name, email: p.email, availability: p.availability, maxPerWeek: p.maxPerWeek, userId: p.user?.id ?? null, score: r.score };
}

/**
 * Who can host HR interviews: active, activated HR/admin accounts, and activated interviewer accounts
 * whose interviewer profile is in the Human Resources department (HR staff added via the Interviewers page).
 */
const hrHostWhere = (): Prisma.UserWhereInput => ({
  active: true,
  passwordHash: { not: null },
  OR: [{ role: { in: ["hr", "admin"] } }, { role: "interviewer", interviewer: { department: { in: departmentNamesFor(HR_DEPARTMENT), mode: "insensitive" } } }],
});
const hrHostSelect = { id: true, name: true, title: true, email: true, role: true, interviewerId: true } satisfies Prisma.UserSelect;

async function hrHost(db: Db, hostUserId: string | undefined, actor: SessionUser): Promise<Host & { kind: "hr" }> {
  if (!hostUserId) throw new ApiError(400, "Choose the HR interviewer.");
  if (hostUserId === actor.id) throw new ApiError(400, "That's you: use “Assign to myself” instead.");
  const u = await db.user.findFirst({ where: { id: hostUserId, ...hrHostWhere() }, select: hrHostSelect });
  if (!u) {
    const any = await db.user.findUnique({ where: { id: hostUserId }, select: { name: true, role: true, active: true, passwordHash: true } });
    if (any && any.role !== "candidate" && (!any.active || !any.passwordHash)) throw new ApiError(409, `${any.name}'s account isn't active, so they can't host interviews.`);
    throw new ApiError(404, "HR interviewer not found. Choose an HR user or an interviewer in the Human Resources department.");
  }
  return { kind: "hr", id: u.id, name: u.name, email: u.email, interviewerId: u.interviewerId };
}

/** HR hosts that can be assigned an HR interview (the signed-in user excluded), with their upcoming load. */
export async function listHrHosts(actor: SessionUser) {
  const users = await prisma.user.findMany({ where: { ...hrHostWhere(), id: { not: actor.id } }, select: hrHostSelect, orderBy: { name: "asc" } });
  const now = new Date();
  const counts = await Promise.all(users.map((u) => prisma.interview.count({ where: { ...personWhere(u.id, u.interviewerId), status: "Scheduled", startsAt: { gte: now } } })));
  return users.map(({ interviewerId: _iv, ...u }, i) => ({ ...u, upcoming: counts[i] }));
}

const meetingSpec = (o: { round: string; candidate: string; job: string; host: string; startsAt: Date; endsAt: Date }): MeetingSpec => ({
  title: `${o.round}: ${o.candidate} (${o.job})`,
  description: `TalentFlow interview\nCandidate: ${o.candidate}\nRole: ${o.job}\nInterviewer: ${o.host}`,
  startsAt: o.startsAt,
  endsAt: o.endsAt,
  timezone: TZ,
  requestId: randomUUID(),
});

const providerMsg = (e: unknown) => (e instanceof ProviderError || e instanceof ApiError ? e.message : "The provider returned an unexpected error.");

/* ------------------------------------------------------------------ */
/* Emails                                                               */
/* ------------------------------------------------------------------ */
/** `skipped`: deliberately not sent (the recipient made the change themselves, or nothing changed for them). */
export type PartyMail = MailOutcome | { sent: false; skipped: string };
type Emails = { candidate: PartyMail; interviewer: PartyMail; previousInterviewer?: PartyMail };
const skip = (why: string): Promise<PartyMail> => Promise.resolve({ sent: false, skipped: why });

async function emailParties(
  actor: SessionUser,
  row: IvRow,
  event: "scheduled" | "rescheduled" | "cancelled",
  origin: string,
  extra: { previousWhen?: string; reason?: string; previousHost?: { id?: string; name: string; email: string; portal?: "interviewer" | "hr" }; candidateUnchanged?: boolean } = {},
  ip?: string | null,
): Promise<Emails> {
  const when = whenOf(row.startsAt, row.endsAt, row.timezone);
  const host = row.interviewer ?? row.hostUser;
  const base = { candidateName: row.candidate.name, jobTitle: row.application.job.title, round: row.round, when, previousWhen: extra.previousWhen, withName: hostName(row), provider: row.provider, meetingLink: row.meetingLink, reason: extra.reason };
  // interviewer accounts (also HR-department interviewers hosting HR interviews) use the interviewer portal
  const portal = row.interviewerId || row.hostUser?.role === "interviewer" ? `${origin}/interviewer/interviews/${row.id}` : `${origin}/hr/interviews/${row.id}`;
  const send = (to: string, mail: ReturnType<typeof interviewEmail>) => deliverEmail({ to, subject: mail.subject, text: mail.text, html: mail.html, kind: `interview_${event}`, interviewId: row.id });
  // HR interviews: no email to yourself about a change you made (the first booking still confirms it to you).
  const selfHost = row.kind === "HR" && row.hostUserId === actor.id && event !== "scheduled";
  const selfPrevious = !!extra.previousHost?.id && extra.previousHost.id === actor.id;
  const [candidate, interviewer, previousInterviewer] = await Promise.all([
    extra.candidateUnchanged ? skip("Nothing changed for the candidate.") : send(row.candidate.email, interviewEmail({ ...base, event, audience: "candidate", recipientName: row.candidate.name })),
    selfHost ? skip("You made this change.") : host ? send(host.email, interviewEmail({ ...base, event: extra.previousHost && event === "rescheduled" ? "scheduled" : event, previousWhen: extra.previousHost ? undefined : extra.previousWhen, audience: "interviewer", recipientName: host.name, portalLink: portal, notes: row.notes || undefined })) : Promise.resolve<MailOutcome>({ sent: false, error: "No interviewer email." }),
    extra.previousHost && selfPrevious
      ? skip("You made this change.")
      : extra.previousHost
      ? send(extra.previousHost.email, interviewEmail({ ...base, event: "cancelled", audience: "interviewer", recipientName: extra.previousHost.name, reason: `Reassigned to ${hostName(row)}`, portalLink: extra.previousHost.portal === "interviewer" ? `${origin}/interviewer/interviews` : `${origin}/hr/interviews/${row.id}` }))
      : Promise.resolve(undefined),
  ]);
  const bad = (m?: PartyMail) => !!m && !m.sent && !("skipped" in m);
  const failed = [bad(candidate) && "candidate", bad(interviewer) && "interviewer", bad(previousInterviewer) && "previous interviewer"].filter(Boolean);
  await audit(prisma, actor, failed.length ? "Interview email failed" : "Sent interview emails", `${row.candidate.name} · ${row.round} (${event})${failed.length ? `: not delivered to ${failed.join(", ")}` : ""}`, { candidateId: row.candidateId, applicationId: row.applicationId, ip });
  return { candidate, interviewer, ...(previousInterviewer && { previousInterviewer }) };
}

/* ------------------------------------------------------------------ */
/* Schedule                                                             */
/* ------------------------------------------------------------------ */
export async function scheduleInterview(user: SessionUser, input: ScheduleDTO, origin: string, ip?: string | null) {
  const rule = slotRuleError(input.date, input.time, input.duration);
  if (rule) throw new ApiError(422, rule);
  const app = await loadApplication(prisma, input.applicationId);
  const needStage = input.kind === "Technical" ? "Technical" : "HR Round";
  if (app.stage !== needStage) throw new ApiError(409, `${input.kind === "Technical" ? "Technical interviews are scheduled once the candidate reaches the Technical stage" : "HR interviews are scheduled in the HR Round"} (current stage: ${app.stage}).`);
  const open = await prisma.interview.count({ where: { applicationId: app.id, kind: input.kind, status: "Scheduled" } });
  if (open) throw new ApiError(409, `${app.candidate.name} already has a scheduled ${input.kind === "HR" ? "HR" : "technical"} interview. Reschedule or cancel it instead.`);
  if (input.kind === "HR" && app.hrEvaluation) throw new ApiError(409, `HR interview feedback is already recorded for ${app.candidate.name}. Review it and make the final decision instead.`);

  const host: Host & { score?: number } =
    input.kind === "Technical" ? await technicalHost(prisma, app, input.interviewerId, input.date) : input.assignment === "other" ? await hrHost(prisma, input.hostUserId, user) : { kind: "hr", id: user.id, name: user.name, email: user.email };
  // Check before touching the provider so a taken slot doesn't create (and then delete) a meeting.
  await assertSlotFree(prisma, host, app.candidateId, input.date, input.time, input.duration);
  const { startsAt, endsAt } = slotInstant(input.date, input.time, input.duration);

  const pid = providerIdOf(input.provider);
  let link: string | null = null;
  let source: string = "none";
  let created: { meetingId: string | null; eventId: string | null } | null = null;
  const conn = pid ? await connectedProvider(pid) : null;
  if (pid && conn) {
    try {
      const m = await conn.client.create(conn.secrets, meetingSpec({ round: input.round, candidate: app.candidate.name, job: app.job.title, host: host.name, startsAt, endsAt }));
      created = { meetingId: m.meetingId, eventId: m.eventId };
      link = m.joinUrl;
      source = pid;
    } catch (e) {
      await flagProviderError(pid, e);
      log.warn("meeting_create_failed", { provider: pid, applicationId: app.id });
      throw new ApiError(502, `Couldn't create the ${PROVIDER_LABEL[pid]} meeting: ${providerMsg(e)} The interview was not scheduled and no emails were sent.`);
    }
  } else if (pid) {
    const err = manualLinkError(pid, input.meetingLink);
    if (err) throw new ApiError(400, `${PROVIDER_LABEL[pid]} isn't connected, so paste the meeting link. ${err}`);
    link = input.meetingLink!.trim();
    source = "manual";
  } else if (isManualProvider(input.provider)) {
    const err = customLinkError(input.meetingLink);
    if (err) throw new ApiError(400, err);
    link = input.meetingLink!.trim();
    source = "manual";
  }

  let id: string;
  try {
    id = await transaction(async (tx) => {
      await lockKeys(tx, [...hostKeys(host), `cand:${app.candidateId}`]);
      await assertSlotFree(tx, host, app.candidateId, input.date, input.time, input.duration);
      const cur = await tx.application.findUniqueOrThrow({ where: { id: app.id }, select: { stage: true, status: true, hrEvaluation: true } });
      if (cur.stage !== needStage) throw new ApiError(409, `The application moved to ${cur.stage} in the meantime. Reload and try again.`);
      if (input.kind === "HR" && cur.hrEvaluation) throw new ApiError(409, "HR interview feedback was recorded in the meantime. Reload the page.");
      const iv = await tx.interview.create({
        data: {
          applicationId: app.id,
          candidateId: app.candidateId,
          ...(host.kind === "hr" ? { hostUserId: host.id } : { interviewerId: host.id }),
          kind: input.kind,
          round: input.round,
          startsAt,
          endsAt,
          timezone: TZ,
          duration: input.duration,
          mode: input.provider === "Onsite" ? "Onsite" : "Video",
          provider: input.provider,
          meetingLink: link,
          meetingSource: source,
          providerMeetingId: created?.meetingId ?? null,
          providerEventId: created?.eventId ?? null,
          meetingStatus: created ? "created" : "none",
          recommendationScore: host.score ?? null,
          createdById: user.id,
          responsibleUserId: input.kind === "HR" ? user.id : null,
          notes: input.notes ?? "",
        },
      });
      const note = `${input.round} scheduled with ${host.name}${input.kind === "HR" ? (host.id === user.id ? " (self-assigned)" : ` (assigned by ${user.name})`) : ""} on ${input.date} ${input.time} ${SCHEDULING_TZ_LABEL} (${input.provider}${source === "manual" ? ", manual link" : ""})`;
      await tx.interviewEvent.create({ data: { interviewId: iv.id, action: "Scheduled", toStartsAt: startsAt, actorId: user.id, actor: user.name, note } });
      await tx.stageEvent.create({ data: { applicationId: app.id, stage: cur.stage, note, actor: user.name } });
      if (cur.status === "On Hold") await tx.application.updateMany({ where: { id: app.id, status: "On Hold" }, data: { status: "In Progress" } });
      await audit(tx, user, "Scheduled interview", `${app.candidate.name} · ${input.round} with ${host.name} on ${input.date} ${input.time}`, { candidateId: app.candidateId, applicationId: app.id, ip });
      return iv.id;
    });
  } catch (e) {
    if (created && pid && conn) {
      // The booking didn't persist: remove the meeting we just created so nothing is left orphaned.
      await conn.client.cancel(conn.secrets, created).catch((err) => log.error("orphaned_provider_meeting", { provider: pid, meetingId: created!.meetingId, eventId: created!.eventId, err: providerMsg(err) }));
    }
    if (isOverlapViolation(e)) throw new ApiError(409, "That slot was just booked by someone else. Pick another available slot.");
    if (isOpenDuplicate(e)) throw new ApiError(409, `${app.candidate.name} already has a scheduled ${input.kind === "HR" ? "HR" : "technical"} interview. Reload the page.`);
    throw e;
  }
  const row = await prisma.interview.findUniqueOrThrow({ where: { id }, include: ivInclude });
  const emails = await emailParties(user, row, "scheduled", origin, {}, ip);
  return { interview: toInterviewDTO(row), emails };
}

/* ------------------------------------------------------------------ */
/* Reschedule                                                           */
/* ------------------------------------------------------------------ */
async function loadScheduled(id: string) {
  const row = await prisma.interview.findUnique({ where: { id }, include: { ...ivInclude, interviewer: { select: { id: true, name: true, email: true, availability: true, maxPerWeek: true } } } });
  if (!row) throw new ApiError(404, "Interview not found");
  if (row.status !== "Scheduled") throw new ApiError(409, `Only scheduled interviews can be changed (this one is ${row.status.toLowerCase()}).`);
  return row;
}

export async function rescheduleInterview(user: SessionUser, id: string, input: RescheduleDTO, origin: string, ip?: string | null) {
  const row = await loadScheduled(id);
  const reassigning = row.kind === "HR" && (input.assignment === "self" ? row.hostUserId !== user.id : input.assignment === "other" && input.hostUserId !== row.hostUserId);
  assertCanManage(user, row, reassigning ? "reassign" : "change");
  if (row.kind === "HR" && row.startsAt.getTime() <= Date.now()) throw new ApiError(409, "This HR interview has already started, so it can't be rescheduled or reassigned. Submit the feedback, or cancel it.");
  const duration = input.duration ?? row.duration;
  const rule = slotRuleError(input.date, input.time, duration);
  if (rule) throw new ApiError(422, rule);
  const app = await loadApplication(prisma, row.applicationId);

  let host: Host;
  let previousHost: { id?: string; name: string; email: string; portal?: "interviewer" | "hr" } | undefined;
  if (row.kind === "Technical") {
    const target = input.interviewerId ?? row.interviewerId!;
    host = await technicalHost(prisma, app, target, input.date, id);
    if (target !== row.interviewerId && row.interviewer) previousHost = { name: row.interviewer.name, email: row.interviewer.email, portal: "interviewer" };
  } else {
    if (input.interviewerId) throw new ApiError(400, "HR interviews are hosted by an HR user: reassign with “Assign to myself” or “Assign to another HR”.");
    if (!reassigning) host = { kind: "hr", id: row.hostUserId!, name: row.hostUser?.name ?? "", email: row.hostUser?.email ?? "" };
    else {
      host = input.assignment === "self" ? { kind: "hr", id: user.id, name: user.name, email: user.email } : await hrHost(prisma, input.hostUserId, user);
      if (row.hostUser) previousHost = { id: row.hostUser.id, name: row.hostUser.name, email: row.hostUser.email, portal: row.hostUser.role === "interviewer" ? "interviewer" : "hr" };
    }
  }
  if (row.kind === "Technical" && (input.assignment || input.hostUserId)) throw new ApiError(400, "Technical interviews are reassigned to another interviewer, not an HR user.");

  const pid = managedProvider(row);
  let link = row.meetingLink;
  if (input.meetingLink !== undefined && input.meetingLink.trim() !== (row.meetingLink ?? "")) {
    if (pid) throw new ApiError(400, `This meeting link is managed by ${PROVIDER_LABEL[pid]}; it is updated automatically.`);
    const manualPid = providerIdOf(row.provider);
    if (!manualPid && !isManualProvider(row.provider)) throw new ApiError(400, "Onsite interviews have no meeting link.");
    const err = manualPid ? manualLinkError(manualPid, input.meetingLink) : customLinkError(input.meetingLink);
    if (err) throw new ApiError(400, err);
    link = input.meetingLink.trim();
  }
  const { startsAt, endsAt } = slotInstant(input.date, input.time, duration);
  const sameTime = startsAt.getTime() === row.startsAt.getTime() && duration === row.duration;
  if (sameTime && host.id === (row.interviewerId ?? row.hostUserId) && link === row.meetingLink) throw new ApiError(400, "Nothing changed: pick a different time, interviewer or link.");

  await assertSlotFree(prisma, host, row.candidateId, input.date, input.time, duration, id);

  // Provider-created meeting: move it first; if that fails nothing changes locally.
  const ref = { meetingId: row.providerMeetingId, eventId: row.providerEventId };
  const conn = pid && row.meetingStatus !== "cancelled" ? await providerForExisting(pid).catch((e) => e as Error) : null;
  if (conn instanceof Error) throw new ApiError(502, `Couldn't update the ${PROVIDER_LABEL[pid!]} meeting: ${providerMsg(conn)} Nothing was changed.`);
  const oldSpec = meetingSpec({ round: row.round, candidate: row.candidate.name, job: row.application.job.title, host: hostName(row), startsAt: row.startsAt, endsAt: row.endsAt });
  if (conn && pid) {
    try {
      await conn.client.update(conn.secrets, ref, meetingSpec({ round: row.round, candidate: row.candidate.name, job: row.application.job.title, host: host.name, startsAt, endsAt }));
    } catch (e) {
      await flagProviderError(pid, e);
      throw new ApiError(502, `Couldn't update the ${PROVIDER_LABEL[pid]} meeting: ${providerMsg(e)} The interview was not changed and no emails were sent.`);
    }
  }
  const prev = utcToZoned(row.startsAt, row.timezone);
  const previousWhen = whenOf(row.startsAt, row.endsAt, row.timezone);
  try {
    await transaction(async (tx) => {
      await lockKeys(tx, [...hostKeys(host), `cand:${row.candidateId}`]);
      await assertSlotFree(tx, host, row.candidateId, input.date, input.time, duration, id);
      const res = await tx.interview.updateMany({
        where: { id, status: "Scheduled", startsAt: row.startsAt, updatedAt: row.updatedAt },
        data: {
          startsAt,
          endsAt,
          duration,
          meetingLink: link,
          rescheduledFrom: `${prev.date} ${prev.time}`,
          ...(host.kind === "interviewer" && { interviewerId: host.id, recommendationScore: (host as Host & { score?: number }).score ?? row.recommendationScore }),
          ...(host.kind === "hr" && { hostUserId: host.id }),
          // pin the responsible HR on older rows before the host changes (it used to fall back to the host)
          ...(row.kind === "HR" && !row.responsibleUserId && { responsibleUserId: responsibleOf(row) }),
          ...(conn && { meetingStatus: "updated" }),
        },
      });
      if (res.count === 0) throw new ApiError(409, "This interview changed in the meantime. Reload and try again.");
      const moved = !sameTime;
      const note = `${row.round} ${moved ? `moved from ${prev.date} ${prev.time} to ${input.date} ${input.time} ${SCHEDULING_TZ_LABEL}` : `on ${prev.date} ${prev.time} ${SCHEDULING_TZ_LABEL}`}${previousHost ? `${moved ? "," : ""} reassigned from ${previousHost.name} to ${host.name}` : link !== row.meetingLink && !moved ? " meeting link updated" : ""}: ${input.reason}`;
      await tx.interviewEvent.create({ data: { interviewId: id, action: moved ? "Rescheduled" : previousHost ? "Reassigned" : "Meeting updated", fromStartsAt: row.startsAt, toStartsAt: startsAt, actorId: user.id, actor: user.name, note } });
      await tx.stageEvent.create({ data: { applicationId: row.applicationId, stage: app.stage, note, actor: user.name } });
      await audit(tx, user, moved ? "Rescheduled interview" : previousHost ? "Reassigned interview" : "Updated interview", `${row.candidate.name} · ${note}`, { candidateId: row.candidateId, applicationId: row.applicationId, ip });
    });
  } catch (e) {
    if (conn && pid) await conn.client.update(conn.secrets, ref, oldSpec).catch((err) => log.error("provider_meeting_revert_failed", { provider: pid, interviewId: id, err: providerMsg(err) }));
    if (isOverlapViolation(e)) throw new ApiError(409, "That slot was just booked by someone else. Pick another available slot.");
    throw e;
  }
  const fresh = await prisma.interview.findUniqueOrThrow({ where: { id }, include: ivInclude });
  const emails = await emailParties(user, fresh, "rescheduled", origin, { previousWhen, previousHost, candidateUnchanged: sameTime && link === row.meetingLink }, ip);
  return { interview: toInterviewDTO(fresh), emails };
}

/* ------------------------------------------------------------------ */
/* Cancel                                                               */
/* ------------------------------------------------------------------ */
export async function cancelInterview(user: SessionUser, id: string, input: CancelDTO, origin: string, ip?: string | null) {
  const row = await loadScheduled(id);
  assertCanManage(user, row, "change");
  const pid = managedProvider(row);
  let meetingStatus = row.meetingStatus;
  let warning: string | undefined;
  if (pid && row.meetingStatus !== "cancelled") {
    try {
      const conn = await providerForExisting(pid);
      await conn.client.cancel(conn.secrets, { meetingId: row.providerMeetingId, eventId: row.providerEventId });
      meetingStatus = "cancelled";
    } catch (e) {
      await flagProviderError(pid, e);
      if (!input.force) throw new ApiError(502, `Couldn't cancel the ${PROVIDER_LABEL[pid]} meeting: ${providerMsg(e)} The interview is still scheduled. Try again, or cancel anyway and remove the meeting in ${PROVIDER_LABEL[pid]} yourself.`, { canForce: true });
      meetingStatus = "cancel_failed";
      warning = `The interview was cancelled, but the ${PROVIDER_LABEL[pid]} meeting couldn't be removed. Delete it in ${PROVIDER_LABEL[pid]} manually.`;
    }
  }
  const app = await prisma.application.findUniqueOrThrow({ where: { id: row.applicationId }, select: { stage: true } });
  await transaction(async (tx) => {
    const res = await tx.interview.updateMany({ where: { id, status: "Scheduled" }, data: { status: "Cancelled", cancelReason: input.reason, cancelledAt: new Date(), cancelledById: user.id, meetingStatus } });
    if (res.count === 0) throw new ApiError(409, "This interview changed in the meantime. Reload and try again.");
    const z = utcToZoned(row.startsAt, row.timezone);
    const note = `${row.round} on ${z.date} ${z.time} ${SCHEDULING_TZ_LABEL} with ${hostName(row)} cancelled: ${input.reason}${meetingStatus === "cancel_failed" ? ` (${PROVIDER_LABEL[pid!]} meeting could not be removed)` : ""}`;
    await tx.interviewEvent.create({ data: { interviewId: id, action: "Cancelled", fromStartsAt: row.startsAt, actorId: user.id, actor: user.name, note } });
    await tx.stageEvent.create({ data: { applicationId: row.applicationId, stage: app.stage, note, actor: user.name } });
    await audit(tx, user, "Cancelled interview", `${row.candidate.name} · ${note}`, { candidateId: row.candidateId, applicationId: row.applicationId, ip });
  });
  const fresh = await prisma.interview.findUniqueOrThrow({ where: { id }, include: ivInclude });
  const emails = await emailParties(user, fresh, "cancelled", origin, { reason: input.reason }, ip);
  return { interview: toInterviewDTO(fresh), emails, ...(warning && { warning }) };
}

/* ------------------------------------------------------------------ */
/* Feedback                                                             */
/* ------------------------------------------------------------------ */
/**
 * Scorecard by the assigned interviewer, once, after the interview has started. Atomically stores the
 * feedback, completes the interview and moves the application: Hire / Strong Hire → HR Round;
 * No Hire / Strong No Hire → stays in Technical with status On Hold (for HR to decide).
 */
export async function submitFeedback(user: SessionUser, id: string, input: FeedbackInput, ip?: string | null) {
  if (!user.interviewerId) throw new ApiError(403, "Only interviewers can submit interview feedback.");
  const row = await prisma.interview.findUnique({ where: { id }, include: ivInclude });
  if (!row) throw new ApiError(404, "Interview not found");
  if (row.interviewerId !== user.interviewerId) throw new ApiError(403, "Only the interviewer assigned to this interview can submit its feedback.");
  const state = scorecardState(row, !!(await prisma.feedback.findUnique({ where: { interviewId: id }, select: { id: true } })));
  if (!state.canSubmit) throw new ApiError(row.startsAt.getTime() > Date.now() && row.status === "Scheduled" && row.kind === "Technical" ? 422 : 409, state.reason!);

  const overall = overallScore(input.ratings);
  const positive = isPositiveRecommendation(input.recommendation);
  const ratings = SCORECARD_CRITERIA.map((skill) => ({ skill, score: input.ratings.find((r) => r.skill === skill)!.score }));
  let transition: "HR Round" | "On Hold" | null = null;
  try {
    await transaction(async (tx) => {
      const now = new Date();
      const claimed = await tx.interview.updateMany({ where: { id, interviewerId: user.interviewerId, status: "Scheduled", feedback: "Pending", startsAt: { lte: now } }, data: { status: "Completed", feedback: "Submitted" } });
      if (claimed.count === 0) throw new ApiError(409, "Feedback has already been submitted, or the interview was cancelled. Reload the page.");
      await tx.feedback.create({ data: { interviewId: id, applicationId: row.applicationId, interviewerId: user.interviewerId!, round: row.round, ratings, overall, recommendation: input.recommendation, strengths: input.strengths, weaknesses: input.weaknesses, notes: input.notes } });
      await tx.interviewEvent.create({ data: { interviewId: id, action: "Feedback submitted", actorId: user.id, actor: user.name, note: `${input.recommendation} · ${overall}/5` } });
      const app = await tx.application.findUniqueOrThrow({ where: { id: row.applicationId }, select: { stage: true, status: true } });
      if (app.stage === "Technical") {
        const data = positive ? { stage: "HR Round", status: "In Progress" } : { status: "On Hold" };
        const moved = await tx.application.updateMany({ where: { id: row.applicationId, stage: "Technical" }, data });
        if (moved.count) {
          transition = positive ? "HR Round" : "On Hold";
          await tx.stageEvent.create({
            data: {
              applicationId: row.applicationId,
              stage: positive ? "HR Round" : "Technical",
              note: positive ? `Technical feedback: ${input.recommendation} (${overall}/5) — moved to HR Round` : `Technical feedback: ${input.recommendation} (${overall}/5) — on hold for HR review`,
              actor: user.name,
            },
          });
        }
      } else {
        await tx.stageEvent.create({ data: { applicationId: row.applicationId, stage: app.stage, note: `Technical feedback recorded: ${input.recommendation} (${overall}/5); the application was already at ${app.stage}, so its stage was not changed`, actor: user.name } });
      }
      await audit(tx, user, "Submitted feedback", `${row.candidate.name} · ${row.round} (${input.recommendation}, ${overall}/5)${transition ? ` → ${transition}` : ""}`, { candidateId: row.candidateId, applicationId: row.applicationId, ip });
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ApiError(409, "Feedback has already been submitted for this interview.");
    throw e;
  }
  const [fresh, fb, app] = await Promise.all([
    prisma.interview.findUniqueOrThrow({ where: { id }, include: ivInclude }),
    prisma.feedback.findUniqueOrThrow({ where: { interviewId: id }, include: fbInclude }),
    prisma.application.findUniqueOrThrow({ where: { id: row.applicationId }, include: { history: true } }),
  ]);
  return { interview: toInterviewDTO(fresh), feedback: toFeedbackDTO(fb), application: toApplication(app), transition };
}
