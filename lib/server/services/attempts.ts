import "server-only";
import { Prisma, type AssessmentAttempt } from "@prisma/client";
import { statusForStage } from "@/lib/mock/logic";
import { DEADLINE_GRACE_SEC } from "@/lib/validation/portal";
import { prisma, transaction } from "../db";
import { qualified } from "../db-schema";
import { audit, type ExternalActor } from "../audit";
import { log } from "../logger";
import type { SessionUser } from "../session";
import { ApiError } from "../errors";
import { scoreAttempt, type ScoreResult } from "./scoring";
import { runJsTests, type TestCase } from "../code-runner";

type Tx = Prisma.TransactionClient;
export const GRACE_MS = DEADLINE_GRACE_SEC * 1000;
export const isOverdue = (a: Pick<AssessmentAttempt, "deadlineAt">, now = new Date()) => now.getTime() > a.deadlineAt.getTime() + GRACE_MS;

/** Row lock: concurrent autosave / submit / sweep requests for one attempt run one at a time. */
export async function lockAttempt(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM ${Prisma.raw(qualified("AssessmentAttempt"))} WHERE "id" = ${id} FOR UPDATE`;
}
export async function lockInvitation(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM ${Prisma.raw(qualified("Invitation"))} WHERE "id" = ${id} FOR UPDATE`;
}

/** Load the answer keys for an attempt's snapshot and score it. Throws if the keys are unusable. */
async function computeScore(tx: Tx, a: AssessmentAttempt, jobSkills: string[]): Promise<ScoreResult> {
  const [questions, challenges] = await Promise.all([
    tx.question.findMany({ where: { id: { in: a.questionIds } }, select: { id: true, category: true, options: true, answer: true, skill: true } }),
    tx.challenge.findMany({ where: { id: { in: a.challengeIds } }, select: { id: true, starter: true, signals: true, tests: true, skills: true, entry: true } }),
  ]);
  if (questions.length !== a.questionIds.length) throw new Error(`${a.questionIds.length - questions.length} assigned question(s) no longer exist`);
  if (challenges.length !== a.challengeIds.length) throw new Error(`${a.challengeIds.length - challenges.length} assigned challenge(s) no longer exist`);
  // Executable challenges: run the candidate's code against EVERY test (hidden ones included) in the sandbox.
  const code = (a.code ?? {}) as Record<string, unknown>;
  const executed: Record<string, boolean[]> = {};
  await Promise.all(
    challenges.filter((c) => c.entry).map(async (c) => {
      const src = typeof code[c.id] === "string" && (code[c.id] as string).trim() ? (code[c.id] as string) : c.starter;
      executed[c.id] = (await runJsTests(src, c.entry!, c.tests as TestCase[])).map((r) => r.pass);
    }),
  );
  return scoreAttempt({
    executed,
    questions,
    challenges: challenges.map((c) => ({ ...c, tests: c.tests as { input: string; expected: string; hidden?: boolean }[] })),
    answers: (a.answers ?? {}) as Record<string, unknown>,
    code: (a.code ?? {}) as Record<string, unknown>,
    passScore: a.passScore,
    jobSkills,
  });
}

/**
 * Persist a score: attempt summary, AssessmentResult (unique per invitation, so it can't be written
 * twice), and the existing workflow rule — passed → Technical, below the pass mark → Rejected — applied
 * only while the application is still in the Assessment stage.
 */
async function persistScore(tx: Tx, a: AssessmentAttempt, s: ScoreResult, submittedAt: Date, ctx: { assessmentName: string; candidateName: string; stage: string }) {
  await tx.assessmentAttempt.update({
    where: { id: a.id },
    data: {
      obtainedMarks: s.obtainedMarks,
      maxMarks: s.maxMarks,
      percentage: s.percentage,
      passed: s.passed,
      categoryScores: s.categoryScores as unknown as Prisma.InputJsonValue,
      correctCount: s.correct,
      incorrectCount: s.incorrect,
      unansweredCount: s.unanswered,
      scoringError: null,
    },
  });
  await tx.assessmentResult.create({
    data: {
      invitationId: a.invitationId,
      applicationId: a.applicationId,
      assessmentId: a.assessmentId,
      answers: a.answers as Prisma.InputJsonValue,
      code: a.code as Prisma.InputJsonValue,
      codingTests: s.codingTests,
      sections: s.sections as unknown as Prisma.InputJsonValue,
      objectiveScore: s.objectiveScore,
      codingScore: s.codingScore,
      overall: s.percentage,
      passed: s.passed,
      passScore: s.passScore,
      skillScores: s.skillScores,
      codingEvaluator: s.codingEvaluator,
      submittedAt,
      timeTakenMin: Math.max(1, Math.ceil((submittedAt.getTime() - a.startedAt.getTime()) / 60000)),
    },
  });
  if (ctx.stage === "Assessment") {
    const to = s.passed ? "Technical" : "Rejected";
    const reason = s.passed ? null : `Assessment score ${s.percentage}% is below the ${s.passScore}% pass mark.`;
    const moved = await tx.application.updateMany({ where: { id: a.applicationId, stage: "Assessment" }, data: { stage: to, status: statusForStage(to), rejectionReason: reason } });
    if (moved.count) {
      await tx.stageEvent.create({
        data: { applicationId: a.applicationId, stage: to, note: s.passed ? `Assessment passed: ${s.percentage}% (pass mark ${s.passScore}%)` : (reason as string), actor: "Assessment scoring" },
      });
    }
  }
}

/**
 * Close an attempt and score it, exactly once. `submit` = the candidate pressed Submit (Auto Submitted
 * if that arrives after the deadline + grace); `deadline` = time ran out (sweep or late request);
 * `reopened` = the one-time link was opened again after the attempt started (tab closed / refreshed).
 * If scoring fails the attempt is still closed with its answers kept and `scoringError` set, so HR can re-score.
 */
export async function finalizeAttempt(attemptId: string, reason: "submit" | "deadline" | "reopened", actor: ExternalActor | "System") {
  return transaction(async (tx) => {
    await lockAttempt(tx, attemptId);
    const a = await tx.assessmentAttempt.findUniqueOrThrow({
      where: { id: attemptId },
      include: { application: { select: { stage: true, candidate: { select: { name: true } }, job: { select: { skills: true } } } }, assessment: { select: { name: true } } },
    });
    if (a.status !== "In Progress") return { attempt: a, already: true as const };
    const now = new Date();
    const late = isOverdue(a, now);
    const status = reason === "submit" && !late ? "Submitted" : "Auto Submitted";
    const submittedAt = late ? a.deadlineAt : now;

    let score: ScoreResult | null = null;
    let scoringError: string | null = null;
    try {
      score = await computeScore(tx, a, a.application.job.skills);
    } catch (e) {
      scoringError = e instanceof Error ? e.message : String(e);
      log.error("assessment_scoring_failed", { attemptId, error: scoringError });
    }
    const closed = await tx.assessmentAttempt.update({ where: { id: a.id }, data: { status, submittedAt, lastActivityAt: late ? a.lastActivityAt : now, scoringError } });
    await tx.invitation.update({ where: { id: a.invitationId }, data: { status: "Completed", submittedAt } });
    const ctx = { assessmentName: a.assessment.name, candidateName: a.application.candidate.name, stage: a.application.stage };
    if (score) await persistScore(tx, closed, score, submittedAt, ctx);
    const what = status === "Submitted" ? "Submitted assessment" : reason === "reopened" && !late ? "Assessment auto-submitted (link reopened)" : "Assessment auto-submitted (time limit)";
    await audit(tx, actor, what, `${ctx.candidateName} · ${ctx.assessmentName}${score ? ` → ${score.percentage}% (${score.passed ? "Pass" : "Fail"})` : " → scoring failed, answers kept"}`, {
      candidateId: a.candidateId,
      applicationId: a.applicationId,
    });
    return { attempt: await tx.assessmentAttempt.findUniqueOrThrow({ where: { id: a.id } }), already: false as const };
  });
}

/**
 * Lazy enforcement (no job runner in this project): finalize attempts whose deadline has passed — e.g. the
 * candidate closed the browser — and mark unstarted invitations past their expiry as Expired.
 * Called on HR reads and on every candidate request; safe to run concurrently (row locks + status checks).
 */
export async function sweepOverdue(limit = 50) {
  const now = new Date();
  await prisma.invitation.updateMany({ where: { status: { in: ["Pending", "Sent"] }, expiresAt: { lt: now } }, data: { status: "Expired", tokenSealed: null } });
  const due = await prisma.assessmentAttempt.findMany({ where: { status: "In Progress", deadlineAt: { lt: new Date(now.getTime() - GRACE_MS) } }, select: { id: true }, take: limit });
  for (const d of due) {
    try {
      await finalizeAttempt(d.id, "deadline", "System");
    } catch (e) {
      log.error("assessment_auto_submit_failed", { attemptId: d.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return due.length;
}

/** HR: retry scoring for a closed attempt whose scoring failed. */
export async function rescoreAttempt(user: SessionUser, invitationId: string, ip?: string | null) {
  return transaction(async (tx) => {
    const found = await tx.assessmentAttempt.findUnique({ where: { invitationId }, select: { id: true } });
    if (!found) throw new ApiError(404, "Attempt not found");
    await lockAttempt(tx, found.id);
    const a = await tx.assessmentAttempt.findUniqueOrThrow({
      where: { id: found.id },
      include: { invitation: { select: { result: { select: { id: true } } } }, application: { select: { stage: true, candidate: { select: { name: true } }, job: { select: { skills: true } } } }, assessment: { select: { name: true } } },
    });
    if (a.status === "In Progress" || a.status === "Expired") throw new ApiError(409, `The attempt is ${a.status}; only closed attempts can be scored.`);
    if (a.invitation.result) throw new ApiError(409, "This attempt already has a result.");
    let score: ScoreResult;
    try {
      score = await computeScore(tx, a, a.application.job.skills);
    } catch (e) {
      throw new ApiError(422, `Scoring failed again: ${e instanceof Error ? e.message : String(e)}`);
    }
    await persistScore(tx, a, score, a.submittedAt ?? a.deadlineAt, { assessmentName: a.assessment.name, candidateName: a.application.candidate.name, stage: a.application.stage });
    await audit(tx, user, "Re-scored assessment", `${a.application.candidate.name} · ${a.assessment.name} → ${score.percentage}%`, { candidateId: a.candidateId, applicationId: a.applicationId, ip });
    return { ok: true as const, percentage: score.percentage, passed: score.passed };
  });
}
