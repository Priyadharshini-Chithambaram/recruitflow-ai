import "server-only";
import { Prisma } from "@prisma/client";
import type { Candidate, Stage } from "@/lib/mock/types";
import { nowStamp, screenCandidate, statusForStage } from "@/lib/mock/logic";
import { SYNC_EDGES, manualMoveError, type WorkflowSyncDTO } from "@/lib/validation/candidate";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import { log } from "../logger";
import type { SessionUser } from "../session";
import { insertApplication, stamp, toApplication } from "./candidates";
import { autoInviteAfterScreening } from "./invitations";
import { toJob } from "./jobs";

export async function createApplication(user: SessionUser, candidateId: string, jobId: string, ip?: string | null) {
  const c = await prisma.candidate.findUnique({ where: { id: candidateId }, select: { id: true } });
  if (!c) throw new ApiError(404, "Candidate not found");
  // The (candidateId, jobId) unique constraint prevents duplicates, so Read Committed is enough.
  return toApplication(await transaction((tx) => insertApplication(tx, user, candidateId, jobId, ip)));
}

export async function listApplications(filter: { jobId?: string; candidateId?: string }) {
  const rows = await prisma.application.findMany({
    where: { ...(filter.jobId && { jobId: filter.jobId }), ...(filter.candidateId && { candidateId: filter.candidateId }) },
    include: { history: true, candidate: { select: { name: true, email: true } } },
    orderBy: { appliedAt: "desc" },
  });
  return rows.map((a) => ({ ...toApplication(a), candidateName: a.candidate.name, candidateEmail: a.candidate.email }));
}

/**
 * Manual stage change by HR. Rules (lib/validation/candidate.ts → manualMoveError):
 * a written reason is required, Hired is final, Offer/Hired only via their flows.
 * Uses a conditional update on the current stage so two concurrent moves can't both succeed.
 */
/** Human wording for a stage in the activity feed. */
const STAGE_LABEL: Record<string, string> = {
  Applied: "Applied", Screening: "Screening round", Assessment: "Assessment round", Technical: "Technical round",
  "HR Round": "HR round", Offer: "Offer", Hired: "Onboarding (hired)", Rejected: "Rejected",
};
const stageLabel = (s: string) => STAGE_LABEL[s] ?? s;

export async function changeStage(user: SessionUser, id: string, to: Stage, reason: string, ip?: string | null) {
  return transaction(async (tx) => {
    const app = await tx.application.findUnique({ where: { id }, include: { candidate: { select: { name: true } } } });
    if (!app) throw new ApiError(404, "Application not found");
    const err = manualMoveError(app.stage as Stage, to, reason);
    if (err) throw new ApiError(409, err);
    const note = `Manual move to ${to} by ${user.name}: ${reason.trim()}`;
    const res = await tx.application.updateMany({
      where: { id, stage: app.stage },
      data: {
        stage: to,
        status: statusForStage(to),
        rejectionReason: to === "Rejected" ? reason.trim() : null,
      },
    });
    if (res.count === 0) throw new ApiError(409, "The application changed in the meantime — reload and try again.");
    await tx.stageEvent.create({ data: { applicationId: id, stage: to, note, actor: user.name } });
    await audit(tx, user, to === "Rejected" ? "Rejected candidate" : `Moved to ${stageLabel(to)}`, `${app.candidate.name} · ${stageLabel(app.stage)} → ${stageLabel(to)}`, { candidateId: app.candidateId, applicationId: id, ip });
    return toApplication(await tx.application.findUniqueOrThrow({ where: { id }, include: { history: true } }));
  });
}

/**
 * Bridge for modules that still run in the browser (assessment portal, interview feedback, final
 * decision, offers). Their stage effects are accepted only along SYNC_EDGES, only for permitted
 * roles, and only if the application is still in the state the browser saw (optimistic concurrency).
 */
export async function syncWorkflow(user: SessionUser, id: string, ev: WorkflowSyncDTO, ip?: string | null) {
  return transaction(async (tx) => {
    const app = await tx.application.findUnique({ where: { id }, include: { candidate: { select: { name: true } } } });
    if (!app) throw new ApiError(404, "Application not found");
    if (app.stage !== ev.expected.stage || app.status !== ev.expected.status) {
      throw new ApiError(409, `Application is now ${app.stage} (${app.status}); the browser expected ${ev.expected.stage} (${ev.expected.status}).`);
    }
    const role = user.role === "interviewer" ? "interviewer" : "hr";
    const to = ev.patch.stage;
    if (to && to !== app.stage) {
      const edge = SYNC_EDGES.find((e) => e.from === app.stage && e.to === to);
      if (!edge) throw new ApiError(409, `Transition ${app.stage} → ${to} is not allowed.`);
      if (!edge.roles.includes(role)) throw new ApiError(403, "Forbidden");
    }
    if (role === "interviewer") {
      if (app.stage !== "Technical") throw new ApiError(403, "Interviewers can only update applications in the technical stage.");
      if (ev.patch.hrEvaluation !== undefined || ev.patch.decision !== undefined || ev.patch.rejectionReason !== undefined) throw new ApiError(403, "Forbidden");
      if (ev.patch.status && !["On Hold", "In Progress"].includes(ev.patch.status) && !to) throw new ApiError(403, "Forbidden");
    }
    if (ev.patch.status === "Selected" && !["Offer", "Hired"].includes(to ?? app.stage)) throw new ApiError(409, "Invalid status for this stage.");
    // HR feedback and the final decision have their own endpoints with permission checks.
    if (ev.patch.hrEvaluation !== undefined || ev.patch.decision !== undefined) throw new ApiError(409, "HR feedback and final decisions are saved through the HR interview workflow. Reload the page.");

    const data: Prisma.ApplicationUpdateInput = {
      ...(to && { stage: to }),
      ...(ev.patch.status && { status: ev.patch.status }),
      ...(ev.patch.rejectionReason !== undefined && { rejectionReason: ev.patch.rejectionReason }),
      ...(ev.patch.hrEvaluation !== undefined && { hrEvaluation: ev.patch.hrEvaluation === null ? Prisma.DbNull : (ev.patch.hrEvaluation as Prisma.InputJsonValue) }),
      ...(ev.patch.decision !== undefined && { decision: ev.patch.decision === null ? Prisma.DbNull : (ev.patch.decision as Prisma.InputJsonValue) }),
    };
    const res = await tx.application.updateMany({ where: { id, stage: app.stage, status: app.status }, data: data as Prisma.ApplicationUpdateManyMutationInput });
    if (res.count === 0) throw new ApiError(409, "The application changed in the meantime — reload and try again.");
    if (ev.history.length) await tx.stageEvent.createMany({ data: ev.history.map((h) => ({ applicationId: id, stage: h.stage, note: h.note, actor: h.actor })) });
    const note = ev.history.map((h) => h.note).find((n) => /scheduled with/i.test(n)) ?? ev.history[0]?.note ?? "";
    const action = to && to !== app.stage ? (to === "Rejected" ? "Rejected candidate" : `Moved to ${stageLabel(to)}`) : /scheduled with/i.test(note) ? "Scheduled interview" : "Workflow update";
    await audit(tx, user, action, `${app.candidate.name}${to && to !== app.stage ? ` · ${stageLabel(app.stage)} → ${stageLabel(to)}` : ""}${note ? ` (${note.slice(0, 100)})` : ""}`, {
      candidateId: app.candidateId,
      applicationId: id,
      ip,
    });
    return toApplication(await tx.application.findUniqueOrThrow({ where: { id }, include: { history: true } }));
  });
}

/**
 * Resume screening with the configured qualification rules (lib/mock/logic.ts → screenCandidate:
 * required skills 60%, experience band 25%, education 15%, nice-to-have bonus up to 5%).
 * Runs on the candidate's stored resume data (extracted by AI and reviewed by HR, or entered manually).
 * ≥ SCREENING_THRESHOLD (70%) → Assessment; below → Rejected with the reason recorded (HR can override).
 */
export async function runScreening(user: SessionUser, id: string, ip?: string | null, origin?: string) {
  const app = await prisma.application.findUnique({ where: { id }, include: { candidate: true, job: true } });
  if (!app) throw new ApiError(404, "Application not found");
  if (app.stage !== "Applied" && app.stage !== "Screening") {
    throw new ApiError(409, `Screening runs only for new applications; this one is already at ${app.stage}.`);
  }
  const c = app.candidate;
  const resume = (c.resume ?? {}) as Partial<Candidate["resume"]>;
  const input = {
    skills: c.skills,
    experience: c.experience,
    resume: { summary: resume.summary ?? "", workHistory: resume.workHistory ?? [], education: resume.education ?? [], certifications: resume.certifications ?? [], aiExtracted: resume.aiExtracted ?? false },
  } as Pick<Candidate, "skills" | "experience" | "resume">;
  if (!input.skills.length && !input.resume.workHistory.length) {
    throw new ApiError(422, "This candidate has no skills or work history on file, so there is nothing to screen. Add details first.");
  }
  const result = screenCandidate(input, toJob(app.job), nowStamp());
  const to: Stage = result.decision === "Eligible" ? "Assessment" : "Rejected";
  const note =
    to === "Assessment"
      ? `Resume screening: ${result.score}% (threshold ${result.threshold}%) — eligible for assessment`
      : `Resume screening: ${result.score}% is below the ${result.threshold}% threshold`;
  await transaction(async (tx) => {
    const res = await tx.application.updateMany({
      where: { id, stage: app.stage },
      data: {
        match: result.score,
        screening: result as unknown as Prisma.InputJsonValue,
        stage: to,
        status: statusForStage(to),
        rejectionReason: to === "Rejected" ? `Resume match ${result.score}% below ${result.threshold}%` : null,
      },
    });
    if (res.count === 0) throw new ApiError(409, "The application changed in the meantime — reload and try again.");
    await tx.stageEvent.createMany({
      data: [
        { applicationId: id, stage: "Screening", note, actor: "Resume screening" },
        { applicationId: id, stage: to, note: to === "Assessment" ? "Moved to Assessment (screening passed)" : "Rejected at screening — HR can override from the profile", actor: "Resume screening" },
      ],
    });
    await audit(tx, user, to === "Assessment" ? "Eligible — moved to Assessment round" : "Not eligible — rejected at screening", `${c.name} · ${app.job.title} · ${result.score}% match (threshold ${result.threshold}%)`, { candidateId: c.id, applicationId: id, ip });
    await audit(tx, "System", "Assessment eligibility decision", `${c.name} · ${app.job.title}: ${result.decision === "Eligible" ? "eligible" : "not eligible"} (${result.score}% vs ${result.threshold}% threshold)`, { candidateId: c.id, applicationId: id, ip });
  });
  // Screening is committed; the automatic invitation is a separate step so an email/SMTP problem can
  // never undo or block the screening result. Only eligible candidates get past the server-side check.
  let autoInvite: Awaited<ReturnType<typeof autoInviteAfterScreening>> | null = null;
  if (to === "Assessment" && origin) {
    try {
      autoInvite = await autoInviteAfterScreening(user, id, origin, ip);
    } catch (e) {
      log.error("automatic invitation failed", { applicationId: id, err: e instanceof Error ? e.message : "unknown" });
      autoInvite = { outcome: "Not invited", reason: "The automatic invitation failed unexpectedly. Invite the candidate manually.", at: stamp(new Date()) };
      await prisma.application.update({ where: { id }, data: { autoInvite: autoInvite as unknown as Prisma.InputJsonValue } }).catch(() => undefined);
    }
  } else if (to === "Rejected") {
    await prisma.application.update({ where: { id }, data: { autoInvite: { outcome: "Not eligible", reason: `Screening ${result.score}% is below the ${result.threshold}% threshold.`, at: stamp(new Date()) } } });
  }
  return { application: toApplication(await prisma.application.findUniqueOrThrow({ where: { id }, include: { history: true } })), screening: result, autoInvite };
}
