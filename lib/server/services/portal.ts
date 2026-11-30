import "server-only";
import { randomInt } from "node:crypto";
import { Prisma } from "@prisma/client";
import { answersDeltaSchema, candidateIdentitySchema, inviteTokenSchema, type AnswersDelta } from "@/lib/validation/portal";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import { hit, isLimited, rateLimit } from "../rate-limit";
import { candidateFacingName } from "@/lib/assessment-name";
import { runJsTests } from "../code-runner";
import { deletePhoto, putPhoto } from "../storage";
import { hashToken } from "../tokens";
import { finalizeAttempt, isOverdue, lockAttempt, lockInvitation } from "./attempts";

/*
 * Candidate portal. The candidate is identified ONLY by the invitation token (sent in the
 * X-Invitation-Token header, never a cookie, so there is no ambient credential to forge cross-site).
 * Every candidate id, assessment id, time and score is derived on the server from that invitation.
 * Responses are built field by field (explicit DTOs); answer keys are never selected.
 */

/** Aptitude and Reasoning are shuffled together into one block; Technical (and anything else) follows, then coding. */
const MIXED = ["Aptitude", "Reasoning"];
const AFTER_MIXED = ["Technical"];
const BAD_TOKEN_LIMIT = 30; // invalid-token lookups per IP per 10 min
const PER_INVITE_LIMIT = 900; // requests per invitation per 10 min (autosave every few seconds fits)
const VERIFY_FAIL_LIMIT = 10; // wrong name/email entries per invitation per 15 min

// Category is deliberately not sent to the candidate: the portal doesn't label questions as Aptitude/Reasoning/Technical.
export type QuestionDTO = { id: string; text: string; type: string; options: string[]; difficulty: string; marks: number };
/** `runnable`: the code is executed against tests (candidates can Run it on the samples). Hidden tests never leave the server. */
export type ChallengeDTO = { id: string; title: string; difficulty: string; languages: string[]; description: string; starter: string; timeLimit: number; samples: { input: string; expected: string }[]; marks: number; runnable: boolean; entry?: string };

const invInclude = {
  application: { select: { id: true, candidateId: true, candidate: { select: { name: true, email: true, photoKey: true, photoCapturedAt: true } }, job: { select: { title: true } } } },
  assessment: { select: { id: true, name: true, status: true, duration: true, passScore: true, questions: { select: { question: { select: { category: true } } } }, _count: { select: { challenges: true } } } },
  attempt: true,
} satisfies Prisma.InvitationInclude;
type Inv = Prisma.InvitationGetPayload<{ include: typeof invInclude }>;

const candidateActor = (inv: Inv) => ({ label: `Candidate · ${inv.application.candidate.name}` });
const firstName = (n: string) => n.trim().split(/\s+/)[0] ?? "";

/** Token → invitation, with per-IP throttling of invalid tokens and per-invitation request limits. */
async function resolve(token: string | null, ip: string | null): Promise<Inv> {
  const badKey = `portal-bad:${ip ?? "unknown"}`;
  const parsed = inviteTokenSchema.safeParse(token ?? "");
  const [limited, inv] = await Promise.all([
    isLimited(badKey, BAD_TOKEN_LIMIT),
    parsed.success ? prisma.invitation.findUnique({ where: { tokenHash: hashToken(parsed.data) }, include: invInclude }) : null,
  ]);
  if (limited) throw new ApiError(429, "Too many attempts. Please wait a few minutes and try again.");
  if (!inv) {
    await hit(badKey, 600);
    throw new ApiError(404, "This assessment link isn't valid. Please use the exact link from your invitation or contact the recruiter.");
  }
  const rl = await rateLimit(`portal:${inv.id}`, PER_INVITE_LIMIT, 600);
  if (!rl.ok) throw new ApiError(429, "Too many requests. Please slow down.");
  return inv;
}

/** Status checks done on EVERY candidate request. Expired / revoked / closed links are refused. */
async function gate(inv: Inv): Promise<Inv> {
  const now = new Date();
  if (inv.status === "Revoked") throw new ApiError(410, "This invitation was withdrawn by the recruiter. Please contact them if you think this is a mistake.", { status: "Revoked" });
  if ((inv.status === "Pending" || inv.status === "Sent") && inv.expiresAt < now) {
    await prisma.invitation.updateMany({ where: { id: inv.id, status: inv.status }, data: { status: "Expired", tokenSealed: null } });
    inv = { ...inv, status: "Expired" };
  }
  if (inv.status === "Expired") throw new ApiError(410, "This invitation has expired. Please contact the recruiter to request a new one.", { status: "Expired", expiresAt: inv.expiresAt.toISOString() });
  if (inv.attempt?.status === "In Progress" && isOverdue(inv.attempt, now)) {
    await finalizeAttempt(inv.attempt.id, "deadline", "System");
    return (await prisma.invitation.findUniqueOrThrow({ where: { id: inv.id }, include: invInclude })) as Inv;
  }
  return inv;
}

/** Candidate-facing sections: all multiple-choice questions as one block, then coding. No category names. */
function sectionCounts(inv: Inv) {
  const out: { name: string; count: number }[] = [];
  if (inv.assessment.questions.length) out.push({ name: "Questions", count: inv.assessment.questions.length });
  if (inv.assessment._count.challenges) out.push({ name: "Coding", count: inv.assessment._count.challenges });
  return out;
}

function shuffled<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Attempt order: Aptitude + Reasoning randomly interleaved, then Technical (also shuffled), then any other category. */
export function orderQuestions(qs: { questionId: string; category: string }[]): string[] {
  const mixed = shuffled(qs.filter((q) => MIXED.includes(q.category)));
  const after = AFTER_MIXED.flatMap((c) => shuffled(qs.filter((q) => q.category === c)));
  const rest = qs.filter((q) => !MIXED.includes(q.category) && !AFTER_MIXED.includes(q.category));
  return [...mixed, ...after, ...rest].map((q) => q.questionId);
}

/**
 * The candidate must type the email the invitation was issued for (the name is already known and shown).
 * Wrong entries are counted per invitation, so the check can't be brute-forced by someone with only the link.
 */
async function checkIdentity(inv: Inv, raw: unknown) {
  const parsed = candidateIdentitySchema.safeParse(raw);
  if (!parsed.success) throw new ApiError(400, parsed.error.issues[0]?.message ?? "Enter your email address.");
  const key = `portal-verify:${inv.id}`;
  if (await isLimited(key, VERIFY_FAIL_LIMIT)) throw new ApiError(429, "Too many unsuccessful attempts. Please wait 15 minutes and try again, or contact the recruiter.");
  if (parsed.data.email.toLowerCase() !== inv.application.candidate.email.trim().toLowerCase()) {
    await hit(key, 900);
    throw new ApiError(403, "This email doesn't match the invitation. Enter the email address you applied with.");
  }
}

/** Step 1 of the portal: confirm the person opening the link is the invited candidate. */
export async function verifyIdentity(token: string | null, ip: string | null, raw: unknown) {
  const inv = await gate(await resolve(token, ip));
  await checkIdentity(inv, raw);
  await audit(prisma, candidateActor(inv), "Verified identity for assessment", `${inv.application.candidate.name} · ${inv.assessment.name}`, { candidateId: inv.application.candidateId, applicationId: inv.applicationId, ip });
  return { verified: true as const, name: inv.application.candidate.name };
}

/** A captured photo is ~30–120 KB at the portal's 512 px / JPEG 0.82; anything far larger isn't from it. */
const MAX_PHOTO_BYTES = 180 * 1024;

/**
 * Step 2 of the portal: store the photo the candidate just captured (identity re-checked), so HR sees
 * it on the candidate profile. Replaces an earlier photo. Allowed only before the attempt starts.
 */
export async function savePhoto(token: string | null, ip: string | null, raw: unknown) {
  const inv = await gate(await resolve(token, ip));
  if (inv.attempt || (inv.status !== "Pending" && inv.status !== "Sent")) throw new ApiError(409, "The photo can only be changed before the assessment starts.");
  await checkIdentity(inv, raw);
  const photo = (raw as { photo?: unknown } | null)?.photo;
  const m = typeof photo === "string" ? photo.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/) : null;
  if (!m) throw new ApiError(400, "Capture your photo with the camera and try again.");
  const buf = Buffer.from(m[1], "base64");
  if (buf.length < 2000 || buf.length > MAX_PHOTO_BYTES || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) throw new ApiError(400, "That photo couldn't be used. Please take it again.");
  const c = inv.application.candidate;
  const key = await putPhoto(buf, inv.application.candidateId);
  await prisma.candidate.update({ where: { id: inv.application.candidateId }, data: { photoKey: key, photoCapturedAt: new Date() } });
  if (c.photoKey && c.photoKey !== key) await deletePhoto(c.photoKey);
  await audit(prisma, candidateActor(inv), "Captured assessment photo", `${c.name} · ${inv.assessment.name}`, { candidateId: inv.application.candidateId, applicationId: inv.applicationId, ip });
  return { saved: true as const };
}

function attemptState(inv: Inv) {
  const a = inv.attempt;
  return a
    ? { status: a.status, startedAt: a.startedAt.toISOString(), deadlineAt: a.deadlineAt.toISOString(), submittedAt: a.submittedAt?.toISOString() ?? null, durationMin: a.durationMin }
    : { status: "Not Started" as const, startedAt: null, deadlineAt: null, submittedAt: null, durationMin: inv.durationMin ?? inv.assessment.duration };
}

/**
 * Landing data (GET, i.e. the page being opened). The link is single-use once the assessment has started:
 * opening it again while the attempt is running (tab closed, refreshed, another device) submits the answers
 * saved so far and closes the attempt, so a candidate can't leave and come back.
 */
export async function portalOverview(token: string | null, ip: string | null) {
  let inv = await gate(await resolve(token, ip));
  if (inv.attempt?.status === "In Progress") {
    await finalizeAttempt(inv.attempt.id, "reopened", candidateActor(inv));
    inv = (await prisma.invitation.findUniqueOrThrow({ where: { id: inv.id }, include: invInclude })) as Inv;
  }
  return overviewOf(inv);
}

/** Who, which job, instructions, duration and size. No questions, no answers, no score. */
function overviewOf(inv: Inv) {
  const sections = sectionCounts(inv);
  const done = inv.status === "Completed";
  if (!done && !inv.attempt && inv.assessment.status !== "Active") throw new ApiError(410, "This assessment is no longer open. Please contact the recruiter.", { status: "Closed" });
  return {
    status: inv.status as "Pending" | "Sent" | "Started" | "Completed",
    candidateFirstName: firstName(inv.application.candidate.name),
    jobTitle: inv.application.job.title,
    assessmentName: candidateFacingName(inv.assessment.name),
    durationMin: inv.attempt?.durationMin ?? inv.durationMin ?? inv.assessment.duration,
    passScore: inv.assessment.passScore,
    questionCount: sections.reduce((a, s) => a + s.count, 0),
    sections,
    expiresAt: inv.expiresAt.toISOString(),
    attempt: attemptState(inv),
    serverNow: new Date().toISOString(),
  };
}

/** Start (or resume) the single attempt for this invitation. Idempotent; the clock starts on the server. */
export async function startAttempt(token: string | null, ip: string | null, identity: unknown) {
  const inv = await gate(await resolve(token, ip));
  if (inv.attempt) return overviewOf(inv); // already started (double click): just report it — never auto-submit here
  if (inv.status !== "Pending" && inv.status !== "Sent") throw new ApiError(409, `This invitation is ${inv.status}.`, { status: inv.status });
  await checkIdentity(inv, identity); // enforced here too, so the verify step can't be skipped
  const pc = inv.application.candidate.photoCapturedAt;
  if (!inv.application.candidate.photoKey || !pc || pc < inv.sentAt) throw new ApiError(409, "Capture your photo before starting the assessment.", { status: "PhotoRequired" });
  await transaction(async (tx) => {
    await lockInvitation(tx, inv.id);
    const cur = await tx.invitation.findUniqueOrThrow({ where: { id: inv.id }, select: { status: true, expiresAt: true, durationMin: true, attempt: { select: { id: true } } } });
    if (cur.attempt) return; // a concurrent request won
    if (cur.status !== "Pending" && cur.status !== "Sent") throw new ApiError(409, `This invitation is ${cur.status}.`, { status: cur.status });
    const now = new Date();
    if (cur.expiresAt < now) throw new ApiError(410, "This invitation has expired.", { status: "Expired" });
    const asm = await tx.assessment.findUniqueOrThrow({
      where: { id: inv.assessmentId },
      select: { status: true, duration: true, passScore: true, name: true, questions: { orderBy: { position: "asc" }, select: { questionId: true, question: { select: { category: true } } } }, challenges: { orderBy: { position: "asc" }, select: { challengeId: true } } },
    });
    if (asm.status !== "Active") throw new ApiError(410, "This assessment is no longer open. Please contact the recruiter.", { status: "Closed" });
    const questionIds = orderQuestions(asm.questions.map((q) => ({ questionId: q.questionId, category: q.question.category })));
    const challengeIds = asm.challenges.map((c) => c.challengeId);
    if (!questionIds.length && !challengeIds.length) throw new ApiError(409, "This assessment has no questions. Please contact the recruiter.");
    const durationMin = cur.durationMin ?? asm.duration;
    const deadlineAt = new Date(now.getTime() + durationMin * 60000);
    await tx.assessmentAttempt.create({
      data: {
        invitationId: inv.id,
        candidateId: inv.application.candidateId,
        applicationId: inv.applicationId,
        assessmentId: inv.assessmentId,
        status: "In Progress",
        startedAt: now,
        deadlineAt,
        durationMin,
        lastActivityAt: now,
        questionIds,
        challengeIds,
        passScore: asm.passScore,
      },
    });
    await tx.invitation.update({ where: { id: inv.id }, data: { status: "Started", startedAt: now, deadlineAt, tokenSealed: null } });
    await audit(tx, candidateActor(inv), "Started assessment", `${inv.application.candidate.name} · ${asm.name} (${durationMin} min)`, { candidateId: inv.application.candidateId, applicationId: inv.applicationId, ip });
  });
  return overviewOf((await prisma.invitation.findUniqueOrThrow({ where: { id: inv.id }, include: invInclude })) as Inv);
}

function requireInProgress(inv: Inv) {
  const a = inv.attempt;
  if (!a) throw new ApiError(409, "The assessment hasn't been started.", { status: "Not Started" });
  if (a.status !== "In Progress") {
    const msg = a.status === "Expired" ? "This attempt was closed by the recruiter." : a.status === "Auto Submitted" ? "Your saved answers were submitted automatically. This link can't be used again." : "This assessment has already been submitted.";
    throw new ApiError(409, msg, { status: a.status });
  }
  return a;
}

/** Questions for the running attempt. Explicit select: the `answer` column is never read here. */
export async function portalQuestions(token: string | null, ip: string | null) {
  const inv = await gate(await resolve(token, ip));
  const a = requireInProgress(inv);
  const [qs, chs] = await Promise.all([
    prisma.question.findMany({ where: { id: { in: a.questionIds } }, select: { id: true, text: true, type: true, options: true, difficulty: true } }),
    prisma.challenge.findMany({ where: { id: { in: a.challengeIds } }, select: { id: true, title: true, difficulty: true, languages: true, description: true, starter: true, timeLimit: true, tests: true, entry: true } }),
  ]);
  const byQ = new Map(qs.map((q) => [q.id, q]));
  const byC = new Map(chs.map((c) => [c.id, c]));
  const questions: QuestionDTO[] = a.questionIds.flatMap((id) => {
    const q = byQ.get(id);
    return q ? [{ id: q.id, text: q.text, type: q.type, options: q.options, difficulty: q.difficulty, marks: 1 }] : [];
  });
  const challenges: ChallengeDTO[] = a.challengeIds.flatMap((id) => {
    const c = byC.get(id);
    if (!c) return [];
    const samples = ((c.tests as { input: string; expected: string; hidden?: boolean }[]) ?? []).filter((t) => !t.hidden).map((t) => ({ input: String(t.input), expected: String(t.expected) }));
    return [{ id: c.id, title: c.title, difficulty: c.difficulty, languages: c.languages, description: c.description, starter: c.starter, timeLimit: c.timeLimit, samples, marks: 1, runnable: !!c.entry, entry: c.entry ?? undefined }];
  });
  return {
    assessmentName: candidateFacingName(inv.assessment.name),
    questions,
    challenges,
    saved: { answers: a.answers as Record<string, number>, code: a.code as Record<string, string>, flagged: a.flagged, currentIndex: a.currentIndex },
    deadlineAt: a.deadlineAt.toISOString(),
    serverNow: new Date().toISOString(),
  };
}

/** Validate a delta against THIS attempt's assigned questions / challenges and merge it (inside the row lock). */
async function applyDelta(tx: Prisma.TransactionClient, attemptId: string, delta: AnswersDelta) {
  const a = await tx.assessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } });
  if (a.status !== "In Progress") throw new ApiError(409, "This assessment has already been submitted.", { status: a.status });
  if (isOverdue(a)) throw new ApiError(409, "Time is up.", { status: "TimeUp" });
  const qids = Object.keys(delta.answers);
  const foreign = qids.filter((id) => !a.questionIds.includes(id));
  if (foreign.length) throw new ApiError(400, "Answer for a question that isn't part of this assessment.", { questionIds: foreign.slice(0, 5) });
  const cids = Object.keys(delta.code);
  if (cids.some((id) => !a.challengeIds.includes(id))) throw new ApiError(400, "Code for a challenge that isn't part of this assessment.");
  if (delta.flagged?.some((id) => !a.questionIds.includes(id) && !a.challengeIds.includes(id))) throw new ApiError(400, "Flag for an item that isn't part of this assessment.");
  const total = a.questionIds.length + a.challengeIds.length;
  if (delta.currentIndex !== undefined && delta.currentIndex >= total) throw new ApiError(400, "Invalid question position.");
  if (qids.length) {
    const opts = await tx.question.findMany({ where: { id: { in: qids } }, select: { id: true, options: true } });
    const len = new Map(opts.map((o) => [o.id, o.options.length]));
    const bad = qids.filter((id) => delta.answers[id] !== null && (delta.answers[id] as number) >= (len.get(id) ?? 0));
    if (bad.length) throw new ApiError(400, "Answer is not one of the question's options.", { questionIds: bad.slice(0, 5) });
  }
  const answers = { ...(a.answers as Record<string, number>) };
  for (const id of qids) {
    const v = delta.answers[id];
    if (v === null) delete answers[id];
    else answers[id] = v as number;
  }
  const code = { ...(a.code as Record<string, string>), ...delta.code };
  return tx.assessmentAttempt.update({
    where: { id: a.id },
    data: { answers, code, ...(delta.flagged && { flagged: [...new Set(delta.flagged)] }), ...(delta.currentIndex !== undefined && { currentIndex: delta.currentIndex }), lastActivityAt: new Date() },
  });
}

/** Autosave. Repeating the same request yields the same state (idempotent merge). */
export async function saveAnswers(token: string | null, ip: string | null, raw: unknown) {
  const delta = answersDeltaSchema.parse(raw);
  const inv = await gate(await resolve(token, ip));
  const a = requireInProgress(inv);
  try {
    const saved = await transaction(async (tx) => {
      await lockAttempt(tx, a.id);
      return applyDelta(tx, a.id, delta);
    });
    return { ok: true as const, savedAt: saved.lastActivityAt.toISOString(), answered: Object.keys(saved.answers as object).length, deadlineAt: saved.deadlineAt.toISOString(), serverNow: new Date().toISOString() };
  } catch (e) {
    if (e instanceof ApiError && (e.details as { status?: string } | undefined)?.status === "TimeUp") {
      await finalizeAttempt(a.id, "deadline", "System");
      throw new ApiError(409, "Time is up — your saved answers were submitted automatically.", { status: "Auto Submitted" });
    }
    throw e;
  }
}

/** Final submit. Idempotent: a repeated submit returns the same confirmation and never re-scores. */
export async function submitAttempt(token: string | null, ip: string | null, final?: AnswersDelta) {
  const inv = await gate(await resolve(token, ip));
  const a = inv.attempt;
  if (!a) throw new ApiError(409, "The assessment hasn't been started.", { status: "Not Started" });
  if (a.status === "Expired") throw new ApiError(409, "This attempt was closed by the recruiter.", { status: "Expired" });
  if (a.status === "In Progress" && final && (Object.keys(final.answers).length || Object.keys(final.code).length || final.flagged)) {
    await transaction(async (tx) => {
      await lockAttempt(tx, a.id);
      await applyDelta(tx, a.id, final);
    }).catch((e) => {
      // Too late or already closed: the last autosaved state is what gets scored.
      if (!(e instanceof ApiError && e.status === 409)) throw e;
    });
  }
  const r = a.status === "In Progress" ? await finalizeAttempt(a.id, "submit", candidateActor(inv)) : { attempt: a, already: true as const };
  return { status: "Completed" as const, attemptStatus: r.attempt.status, submittedAt: r.attempt.submittedAt?.toISOString() ?? null, alreadySubmitted: r.already };
}

/* ------------------------------ run code (sample tests) ------------------------------ */
const RUN_LIMIT = 60; // runs per invitation per 10 minutes

/**
 * "Run code" in the portal: execute the candidate's current code against the challenge's SAMPLE tests
 * only (hidden tests are used for scoring and never run or revealed here). Sandboxed; see code-runner.
 */
export async function runCode(token: string | null, ip: string | null, raw: unknown) {
  const inv = await gate(await resolve(token, ip));
  const a = requireInProgress(inv);
  const body = raw as { challengeId?: unknown; code?: unknown } | null;
  const challengeId = typeof body?.challengeId === "string" ? body.challengeId : "";
  const code = typeof body?.code === "string" ? body.code : "";
  if (!a.challengeIds.includes(challengeId)) throw new ApiError(400, "That challenge isn't part of this assessment.");
  if (code.length > 20_000) throw new ApiError(413, "Your code is too long (max 20,000 characters).");
  const rl = await rateLimit(`portal-run:${inv.id}`, RUN_LIMIT, 600);
  if (!rl.ok) throw new ApiError(429, "You've run your code many times in a short period. Wait a few minutes and try again.");
  const ch = await prisma.challenge.findUnique({ where: { id: challengeId }, select: { entry: true, tests: true } });
  if (!ch?.entry) throw new ApiError(409, "This challenge can't be run; it is checked after you submit.");
  const samples = ((ch.tests as { input: string; expected: string; hidden?: boolean }[]) ?? []).filter((t) => !t.hidden);
  const runs = await runJsTests(code, ch.entry, samples);
  return {
    results: runs.map((r, i) => ({ input: samples[i].input, expected: samples[i].expected, pass: r.pass, actual: r.actual ?? null, error: r.error ?? null, logs: r.logs, ms: r.ms })),
    passed: runs.filter((r) => r.pass).length,
    total: runs.length,
  };
}
