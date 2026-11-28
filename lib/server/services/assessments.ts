import "server-only";
import { randomInt } from "node:crypto";
import type { Assessment as AssessmentRow, Challenge as ChallengeRow, Job as JobRow, Prisma, Question as QuestionRow } from "@prisma/client";
import type { Assessment, AssessmentCategory, Challenge, Difficulty, Question } from "@/lib/mock/types";
import { skillMatchesStrict } from "@/lib/mock/logic";
import { allocate, codingSupported, pickChallenges } from "@/lib/mock/question-bank";
import type { AssessmentCreateDTO, AssessmentUpdateDTO, ChallengeInputDTO, QuestionEditDTO, QuestionInputDTO } from "@/lib/validation/assessment";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import { rateLimit } from "../rate-limit";
import type { SessionUser } from "../session";
import { DEFAULT_TZ, utcToZoned } from "../time";
import { generateQuestions, type GeneratedQuestion, type ObjectiveCategory } from "./assessment-generate";
import { toJob } from "./jobs";

type Tx = Prisma.TransactionClient;
type AsmWithLinks = AssessmentRow & { questions: { questionId: string; position: number }[]; challenges: { challengeId: string; position: number }[] };

/* --------------------------------- mapping --------------------------------- */
export function toQuestion(r: QuestionRow, opts: { withAnswer: boolean }): Question {
  return {
    id: r.id,
    text: r.text,
    category: r.category as Question["category"],
    type: r.type as Question["type"],
    difficulty: r.difficulty as Difficulty,
    ...(r.options.length ? { options: r.options } : {}),
    ...(opts.withAnswer && r.answer !== null ? { answer: r.answer } : {}),
    ...(r.skill ? { skill: r.skill } : {}),
    source: r.source as Question["source"],
    ...(r.assessmentId ? { assessmentId: r.assessmentId } : {}),
  };
}

export function toChallenge(r: ChallengeRow, stats?: { attempts: number; passed: number }): Challenge {
  return {
    id: r.id,
    title: r.title,
    difficulty: r.difficulty as Difficulty,
    languages: r.languages,
    timeLimit: r.timeLimit,
    attempts: stats?.attempts ?? 0,
    passRate: stats && stats.attempts ? Math.round((stats.passed / stats.attempts) * 100) : 0,
    tags: r.tags,
    skills: r.skills,
    description: r.description,
    starter: r.starter,
    signals: r.signals,
    tests: (r.tests as { input: string; expected: string }[]) ?? [],
  };
}

export function toAssessment(r: AsmWithLinks): Assessment {
  return {
    id: r.id,
    name: r.name,
    jobId: r.jobId,
    categories: r.categories as AssessmentCategory[],
    questionCount: r.questionCount,
    duration: r.duration,
    passScore: r.passScore,
    questionIds: [...r.questions].sort((a, b) => a.position - b.position).map((q) => q.questionId),
    challengeIds: [...r.challenges].sort((a, b) => a.position - b.position).map((c) => c.challengeId),
    status: r.status as Assessment["status"],
    createdAt: utcToZoned(r.createdAt, DEFAULT_TZ).date,
    generatedBy: r.generatedBy,
  };
}

const LINKS = { questions: { select: { questionId: true, position: true } }, challenges: { select: { challengeId: true, position: true } } } as const;

/** Coding-challenge usage from submitted results (codingTests: {challengeId: boolean[]}). */
async function challengeStats() {
  const rows = await prisma.assessmentResult.findMany({ select: { codingTests: true } });
  const stats: Record<string, { attempts: number; passed: number }> = {};
  for (const r of rows) {
    for (const [cid, tests] of Object.entries((r.codingTests as Record<string, boolean[]>) ?? {})) {
      const s = (stats[cid] ??= { attempts: 0, passed: 0 });
      s.attempts++;
      if (Array.isArray(tests) && tests.length && tests.every(Boolean)) s.passed++;
    }
  }
  return stats;
}

/**
 * Everything the assessment pages need. HR gets answer keys; interviewers don't (they only use
 * the coding challenges in live interviews).
 */
export async function assessmentWorkspace(user: SessionUser) {
  const withAnswer = user.role !== "interviewer";
  const [assessments, questions, challenges, stats] = await Promise.all([
    prisma.assessment.findMany({ include: LINKS, orderBy: { createdAt: "desc" } }),
    prisma.question.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.challenge.findMany({ orderBy: { createdAt: "desc" } }),
    challengeStats(),
  ]);
  return {
    assessments: assessments.map(toAssessment),
    questions: questions.map((q) => toQuestion(q, { withAnswer })),
    challenges: challenges.map((c) => toChallenge(c, stats[c.id])),
  };
}

export async function getAssessment(id: string) {
  const r = await prisma.assessment.findUnique({ where: { id }, include: LINKS });
  if (!r) throw new ApiError(404, "Assessment not found");
  return toAssessment(r);
}

/* ------------------------------- question bank ------------------------------- */
export async function createBankQuestion(user: SessionUser, input: QuestionInputDTO, ip?: string | null) {
  return transaction(async (tx) => {
    const r = await tx.question.create({ data: { text: input.text, category: input.category, type: "MCQ", difficulty: input.difficulty, options: input.options, answer: input.answer, skill: input.skill || null, source: "bank" } });
    await audit(tx, user, "Created bank question", `${r.id} · ${r.category}`, { ip });
    return toQuestion(r, { withAnswer: true });
  });
}

export async function deleteBankQuestion(user: SessionUser, id: string, ip?: string | null) {
  return transaction(async (tx) => {
    const q = await tx.question.findUnique({ where: { id }, select: { id: true, source: true, category: true, _count: { select: { usedIn: true } } } });
    if (!q || q.source !== "bank") throw new ApiError(404, "Question not found");
    if (q._count.usedIn) throw new ApiError(409, `Question is used by ${q._count.usedIn} assessment(s).`);
    await tx.question.delete({ where: { id } });
    await audit(tx, user, "Deleted bank question", `${id} · ${q.category}`, { ip });
    return { ok: true as const };
  });
}

/* ------------------------------ coding challenges ------------------------------ */
const challengeData = (i: Partial<ChallengeInputDTO>) => ({ ...i, ...(i.tests ? { tests: i.tests as Prisma.InputJsonValue } : {}) });

export async function createChallenge(user: SessionUser, input: ChallengeInputDTO, ip?: string | null) {
  return transaction(async (tx) => {
    const r = await tx.challenge.create({ data: challengeData(input) as Prisma.ChallengeCreateInput });
    await audit(tx, user, "Created coding challenge", `${r.title} (${r.difficulty})`, { ip });
    return toChallenge(r);
  });
}

export async function updateChallenge(user: SessionUser, id: string, patch: Partial<ChallengeInputDTO>, ip?: string | null) {
  return transaction(async (tx) => {
    const r = await tx.challenge.update({ where: { id }, data: challengeData(patch) });
    await audit(tx, user, "Updated coding challenge", r.title, { ip });
    return toChallenge(r);
  });
}

/** Deleting a challenge detaches it from assessments, unless one of them already has submitted results. */
export async function deleteChallenge(user: SessionUser, id: string, ip?: string | null) {
  return transaction(async (tx) => {
    const c = await tx.challenge.findUnique({ where: { id }, select: { title: true, usedIn: { select: { assessmentId: true, assessment: { select: { name: true, _count: { select: { results: true } } } } } } } });
    if (!c) throw new ApiError(404, "Challenge not found");
    const locked = c.usedIn.filter((u) => u.assessment._count.results > 0);
    if (locked.length) throw new ApiError(409, `Used by an assessment with submitted results (${locked.map((u) => u.assessment.name).join(", ")}). Keep it so candidate history stays complete.`);
    for (const u of c.usedIn) {
      await tx.assessmentChallenge.delete({ where: { assessmentId_challengeId: { assessmentId: u.assessmentId, challengeId: id } } });
      await tx.assessment.update({ where: { id: u.assessmentId }, data: { questionCount: { decrement: 1 } } });
    }
    await tx.challenge.delete({ where: { id } });
    await audit(tx, user, "Deleted coding challenge", `${c.title}${c.usedIn.length ? ` · removed from ${c.usedIn.length} assessment(s)` : ""}`, { ip });
    return { ok: true as const, detachedFrom: c.usedIn.map((u) => u.assessmentId) };
  });
}

/* --------------------------------- generation --------------------------------- */
type Plan = { generated: GeneratedQuestion[]; bankIds: string[]; challengeIds: string[]; generatedBy: string; notes: string[] };

function pickRandom<T>(arr: T[], n: number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

/** Pick MCQs from the curated bank. Never pads: a short category is reported, not filled with other content. */
async function planFromBank(job: JobRow, alloc: Partial<Record<ObjectiveCategory, number>>, exclude: Set<string>) {
  const bank = (await prisma.question.findMany({ where: { source: "bank", type: "MCQ", answer: { not: null } } })).filter((q) => q.options.length === 4 && !exclude.has(q.id));
  const wanted = [...job.skills, ...job.optionalSkills];
  const ids: string[] = [];
  const notes: string[] = [];
  for (const [cat, n] of Object.entries(alloc) as [ObjectiveCategory, number][]) {
    if (!n) continue;
    let pool: QuestionRow[];
    if (cat === "Technical") {
      const matched = bank.filter((q) => ["Technical", "Design", "HR"].includes(q.category) && q.skill && wanted.some((w) => skillMatchesStrict(q.skill!, w)));
      const general = codingSupported(toJob(job)) ? bank.filter((q) => q.category === "Technical" && q.skill === "General") : [];
      pool = [...pickRandom(matched, n), ...pickRandom(general, n)].slice(0, n);
    } else {
      pool = pickRandom(bank.filter((q) => q.category === cat), n);
    }
    ids.push(...pool.map((q) => q.id));
    if (pool.length < n) notes.push(`The question bank has only ${pool.length} ${cat} question(s) for this job (${n} requested).`);
  }
  if (!ids.length) throw new ApiError(409, "The question bank has no matching questions for this job. Add questions to the bank or generate them with AI.");
  return { ids, notes };
}

async function plan(user: SessionUser, job: JobRow, input: { categories: AssessmentCategory[]; questionCount: number; mode: "ai" | "bank" }): Promise<Plan & { categories: AssessmentCategory[] }> {
  const j = toJob(job);
  const coding = input.categories.includes("Coding") && codingSupported(j);
  const challengeIds = coding ? pickChallenges(j, (await prisma.challenge.findMany()).map((c) => toChallenge(c)), 2) : [];
  const categories = input.categories.filter((c) => c !== "Coding" || challengeIds.length > 0);
  const alloc = allocate(categories, input.questionCount, challengeIds.length) as Partial<Record<AssessmentCategory, number>>;
  delete alloc.Coding;
  const objective = alloc as Partial<Record<ObjectiveCategory, number>>;
  const notes: string[] = [];
  if (input.categories.includes("Coding") && !coding) notes.push("Coding challenges are only added for Engineering roles.");
  else if (input.categories.includes("Coding") && !challengeIds.length) notes.push("No coding challenges exist yet, so none were added.");

  if (input.mode === "ai") {
    const rl = await rateLimit(`assessment-generate:${user.id}`, 10, 600);
    if (!rl.ok) throw new ApiError(429, "Too many AI generations. Try again in a few minutes.");
    const { questions, model } = await generateQuestions(job, objective);
    return { generated: questions, bankIds: [], challengeIds, generatedBy: `AI · ${model}`, notes, categories };
  }
  const bank = await planFromBank(job, objective, new Set());
  return { generated: [], bankIds: bank.ids, challengeIds, generatedBy: "Question bank", notes: [...notes, ...bank.notes], categories };
}

/** Write the planned questions and challenges for an assessment (inside the caller's transaction). */
async function attach(tx: Tx, assessmentId: string, p: Plan) {
  const created = p.generated.length
    ? await tx.question.createManyAndReturn({
        data: p.generated.map((q) => ({ text: q.text, category: q.category, type: "MCQ", difficulty: q.difficulty, options: q.options, answer: q.answer, skill: q.skill ?? null, source: "generated", assessmentId })),
        select: { id: true },
      })
    : [];
  const questionIds = [...created.map((c) => c.id), ...p.bankIds];
  if (questionIds.length) await tx.assessmentQuestion.createMany({ data: questionIds.map((questionId, position) => ({ assessmentId, questionId, position })) });
  if (p.challengeIds.length) await tx.assessmentChallenge.createMany({ data: p.challengeIds.map((challengeId, position) => ({ assessmentId, challengeId, position })) });
  return questionIds.length + p.challengeIds.length;
}

async function loadJob(jobId: string) {
  const job = await prisma.job.findUnique({ where: { id: jobId } });
  if (!job) throw new ApiError(404, "Job not found");
  if (job.status === "Archived") throw new ApiError(409, "This job is archived.");
  return job;
}

/**
 * Create an assessment. Questions come from the AI provider (validated) or the question bank.
 * New assessments are always Drafts: HR reviews (and can edit) the questions, then activates it.
 */
export async function createAssessment(user: SessionUser, input: AssessmentCreateDTO, ip?: string | null) {
  const job = await loadJob(input.jobId);
  const p = await plan(user, job, input); // slow AI call stays outside the transaction
  const assessment = await transaction(async (tx) => {
    const a = await tx.assessment.create({ data: { name: input.name, jobId: job.id, categories: p.categories, questionCount: 0, duration: input.duration, passScore: input.passScore, status: "Draft", generatedBy: p.generatedBy } });
    const count = await attach(tx, a.id, p);
    await tx.assessment.update({ where: { id: a.id }, data: { questionCount: count } });
    await audit(tx, user, "Created assessment", `${a.name} · ${count} questions · ${p.generatedBy}`, { ip });
    return a.id;
  });
  return { assessment: await getAssessment(assessment), notes: p.notes };
}

async function usage(tx: Tx | typeof prisma, id: string) {
  const [results, invitations] = await Promise.all([tx.assessmentResult.count({ where: { assessmentId: id } }), tx.invitation.count({ where: { assessmentId: id } })]);
  return { results, invitations };
}

function assertEditable(a: { status: string }, what: string) {
  if (a.status !== "Draft") throw new ApiError(409, `Move the assessment back to Draft to ${what}.`);
}

/** Update details; a different job, categories or question count (or `regenerate`) rebuilds the questions (Draft only). */
export async function updateAssessment(user: SessionUser, id: string, input: AssessmentUpdateDTO, ip?: string | null) {
  const cur = await prisma.assessment.findUnique({ where: { id } });
  if (!cur) throw new ApiError(404, "Assessment not found");
  const structural = input.regenerate || cur.jobId !== input.jobId || cur.questionCount !== input.questionCount || cur.categories.join() !== input.categories.join();
  let p: (Plan & { categories: AssessmentCategory[] }) | null = null;
  if (structural) {
    assertEditable(cur, "regenerate its questions");
    const u = await usage(prisma, id);
    if (u.results || u.invitations) throw new ApiError(409, "Candidates have already been invited to this assessment. Create a new assessment instead.");
    const mode = input.mode ?? (cur.generatedBy.startsWith("AI ·") ? "ai" : "bank");
    p = await plan(user, await loadJob(input.jobId), { ...input, mode });
  }
  await transaction(async (tx) => {
    let questionCount = cur.questionCount;
    if (p) {
      await tx.assessmentQuestion.deleteMany({ where: { assessmentId: id } });
      await tx.assessmentChallenge.deleteMany({ where: { assessmentId: id } });
      await tx.question.deleteMany({ where: { assessmentId: id, source: "generated" } });
      questionCount = await attach(tx, id, p);
    }
    await tx.assessment.update({
      where: { id },
      data: { name: input.name, duration: input.duration, passScore: input.passScore, ...(p ? { jobId: input.jobId, categories: p.categories, questionCount, generatedBy: p.generatedBy } : {}) },
    });
    await audit(tx, user, p ? "Regenerated assessment" : "Updated assessment", p ? `${input.name} · ${questionCount} questions · ${p.generatedBy}` : input.name, { ip });
  });
  return { assessment: await getAssessment(id), regenerated: Boolean(p), notes: p?.notes ?? [] };
}

export async function setAssessmentStatus(user: SessionUser, id: string, status: Assessment["status"], externalUse = 0, ip?: string | null) {
  return transaction(async (tx) => {
    const a = await tx.assessment.findUnique({ where: { id }, include: { questions: { select: { questionId: true } } } });
    if (!a) throw new ApiError(404, "Assessment not found");
    if (status === "Active" && a.questions.length === 0) throw new ApiError(409, "Add at least one objective question before activating.");
    if (status === "Draft" && a.status !== "Draft") {
      const u = await usage(tx, id);
      if (u.results || u.invitations || externalUse) throw new ApiError(409, "Candidates have already been invited to this assessment, so it can't go back to Draft. Close it instead.");
    }
    await tx.assessment.update({ where: { id }, data: { status } });
    await audit(tx, user, status === "Active" ? "Activated assessment" : "Changed assessment status", `${a.name} → ${status}`, { ip });
    return getAssessmentTx(tx, id);
  });
}

async function getAssessmentTx(tx: Tx, id: string) {
  return toAssessment((await tx.assessment.findUniqueOrThrow({ where: { id }, include: LINKS })) as AsmWithLinks);
}

/** Delete an assessment unless candidates have submitted it (`externalResults`: results still held in the browser). */
export async function deleteAssessment(user: SessionUser, id: string, externalResults = 0, ip?: string | null) {
  return transaction(async (tx) => {
    const a = await tx.assessment.findUnique({ where: { id }, select: { name: true, _count: { select: { results: true, attempts: true } } } });
    if (!a) throw new ApiError(404, "Assessment not found");
    if (a._count.results + externalResults > 0) throw new ApiError(409, "This assessment has submitted results. Close it instead to keep candidate history.");
    if (a._count.attempts > 0) throw new ApiError(409, "A candidate has started this assessment. Close it instead to keep candidate history.");
    await tx.assessment.delete({ where: { id } }); // links, generated questions and pending invitations cascade
    await audit(tx, user, "Deleted assessment", a.name, { ip });
    return { ok: true as const };
  });
}

/* --------------------------- HR review of questions --------------------------- */
async function loadForReview(tx: Tx, assessmentId: string, questionId: string) {
  const a = await tx.assessment.findUnique({ where: { id: assessmentId }, select: { id: true, name: true, status: true } });
  if (!a) throw new ApiError(404, "Assessment not found");
  const link = await tx.assessmentQuestion.findUnique({ where: { assessmentId_questionId: { assessmentId, questionId } }, include: { question: true } });
  if (!link) throw new ApiError(404, "Question not found in this assessment");
  return { a, q: link.question };
}

/** Correct a generated question (Draft only). Bank questions are shared, so they can only be removed. */
export async function editAssessmentQuestion(user: SessionUser, assessmentId: string, questionId: string, input: QuestionEditDTO, ip?: string | null) {
  return transaction(async (tx) => {
    const { a, q } = await loadForReview(tx, assessmentId, questionId);
    assertEditable(a, "edit its questions");
    if (q.source !== "generated" || q.assessmentId !== assessmentId) throw new ApiError(409, "Bank questions are shared with other assessments. Remove it from this assessment instead.");
    const r = await tx.question.update({ where: { id: questionId }, data: { text: input.text, options: input.options, answer: input.answer, difficulty: input.difficulty, ...(input.skill !== undefined ? { skill: input.skill || null } : {}) } });
    await audit(tx, user, "Edited assessment question", `${a.name} · ${questionId}`, { ip });
    return toQuestion(r, { withAnswer: true });
  });
}

/** Remove a question from a Draft assessment (a generated question is deleted; a bank question stays in the bank). */
export async function removeAssessmentQuestion(user: SessionUser, assessmentId: string, questionId: string, ip?: string | null) {
  return transaction(async (tx) => {
    const { a, q } = await loadForReview(tx, assessmentId, questionId);
    assertEditable(a, "remove questions");
    const left = await tx.assessmentQuestion.count({ where: { assessmentId } });
    if (left <= 1) throw new ApiError(409, "An assessment needs at least one objective question.");
    await tx.assessmentQuestion.delete({ where: { assessmentId_questionId: { assessmentId, questionId } } });
    if (q.source === "generated" && q.assessmentId === assessmentId) await tx.question.delete({ where: { id: questionId } });
    await tx.assessment.update({ where: { id: assessmentId }, data: { questionCount: { decrement: 1 } } });
    await audit(tx, user, "Removed assessment question", `${a.name} · ${questionId}`, { ip });
    return getAssessmentTx(tx, assessmentId);
  });
}
