import "server-only";
import { Prisma } from "@prisma/client";
import type { Application, FinalDecision, HrEvaluation } from "@/lib/mock/types";
import { canDecide, decisionBlock, hrFeedbackBlock } from "@/lib/hr-round";
import type { DecisionDTO, HrFeedbackDTO } from "@/lib/validation/interview";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import type { SessionUser } from "../session";
import { hrFeedbackSubmittedEmail } from "../email-templates";
import { stamp, toApplication } from "./candidates";
import { ivInclude, responsibleOf, toInterviewDTO, whenOf, type PartyMail } from "./interviews";
import { deliverEmail } from "./outbox";

const viewer = (u: SessionUser) => ({ id: u.id, role: u.role });

/**
 * HR interview feedback, by the HR user assigned to host the interview, once, after it has started.
 * Stores the evaluation on the application (same fields as before), completes the interview and tells the
 * responsible HR. It never changes the stage: the final decision is a separate, manual step.
 */
export async function submitHrFeedback(user: SessionUser, interviewId: string, input: HrFeedbackDTO, origin: string, ip?: string | null) {
  const row = await prisma.interview.findUnique({ where: { id: interviewId }, include: ivInclude });
  if (!row) throw new ApiError(404, "Interview not found");
  const app = await prisma.application.findUniqueOrThrow({ where: { id: row.applicationId }, select: { id: true, stage: true, hrEvaluation: true } });
  const dto = toInterviewDTO(row);
  const block = hrFeedbackBlock(dto, viewer(user), { stage: app.stage as Application["stage"], hrEvaluation: (app.hrEvaluation ?? undefined) as HrEvaluation | undefined });
  if (block) {
    const status = /Only the HR interviewer/.test(block) ? 403 : /opens when/.test(block) ? 422 : 409;
    throw new ApiError(status, block);
  }

  const now = new Date();
  const evaluation: HrEvaluation = { ...input, currentCtc: input.currentCtc ?? "", interviewId, by: user.name, byUserId: user.id, submittedAt: stamp(now) };
  await transaction(async (tx) => {
    // Claim the interview: only one submission can win, and only while it is still this user's and open.
    const claimed = await tx.interview.updateMany({ where: { id: interviewId, kind: "HR", hostUserId: user.id, status: "Scheduled", feedback: "Pending", startsAt: { lte: now } }, data: { status: "Completed", feedback: "Submitted" } });
    if (claimed.count === 0) throw new ApiError(409, "Feedback has already been submitted, or the interview was cancelled or reassigned. Reload the page.");
    const saved = await tx.application.updateMany({ where: { id: app.id, stage: "HR Round", hrEvaluation: { equals: Prisma.DbNull } }, data: { hrEvaluation: evaluation as unknown as Prisma.InputJsonValue } });
    if (saved.count === 0) throw new ApiError(409, "HR feedback was already recorded for this application. Reload the page.");
    await tx.interviewEvent.create({ data: { interviewId, action: "Feedback submitted", actorId: user.id, actor: user.name, note: `HR feedback: communication ${input.communication}/5, experience ${input.experience}/5` } });
    await tx.stageEvent.create({ data: { applicationId: app.id, stage: "HR Round", note: `HR interview feedback submitted by ${user.name}; awaiting the final decision`, actor: user.name } });
    await audit(tx, user, "Submitted HR interview feedback", `${row.candidate.name} · ${row.round}`, { candidateId: row.candidateId, applicationId: app.id, ip });
  });

  // Tell the responsible HR, unless they submitted it themselves.
  const responsibleId = responsibleOf(row);
  let notified: PartyMail = { sent: false, skipped: "You are responsible for this interview." };
  if (responsibleId && responsibleId !== user.id) {
    const r = await prisma.user.findUnique({ where: { id: responsibleId }, select: { name: true, email: true, active: true } });
    if (r?.active) {
      const mail = hrFeedbackSubmittedEmail({ recipientName: r.name, interviewerName: user.name, candidateName: row.candidate.name, jobTitle: row.application.job.title, round: row.round, when: whenOf(row.startsAt, row.endsAt, row.timezone), link: `${origin}/hr/interviews/${interviewId}` });
      notified = await deliverEmail({ to: r.email, subject: mail.subject, text: mail.text, html: mail.html, kind: "hr_feedback_submitted", interviewId });
    } else notified = { sent: false, skipped: "The responsible HR account is inactive." };
  }
  const [fresh, application] = await Promise.all([prisma.interview.findUniqueOrThrow({ where: { id: interviewId }, include: ivInclude }), prisma.application.findUniqueOrThrow({ where: { id: app.id }, include: { history: true } })]);
  return { interview: toInterviewDTO(fresh), application: toApplication(application), notified };
}

/**
 * Final hiring decision by the responsible HR (or an admin), after the HR feedback:
 * Selected → Offer & Hired (stage Offer); Rejected → Rejected with the reason; On Hold → stays in the
 * HR Round for a later decision. Every decision is kept in `decision.history` and the stage history.
 * Candidates put On Hold after a negative technical interview can also be rejected here.
 */
export async function recordDecision(user: SessionUser, applicationId: string, input: DecisionDTO, ip?: string | null) {
  const app = await prisma.application.findUnique({ where: { id: applicationId }, include: { candidate: { select: { id: true, name: true } }, job: { select: { title: true } } } });
  if (!app) throw new ApiError(404, "Application not found");
  const technicalHold = app.stage === "Technical" && app.status === "On Hold";
  const evaluation = (app.hrEvaluation ?? undefined) as HrEvaluation | undefined;
  const prev = (app.decision ?? undefined) as FinalDecision | undefined;

  if (technicalHold) {
    if (input.outcome !== "Rejected") throw new ApiError(409, "After a negative technical interview the candidate can be rejected here, or moved to the HR Round from their profile.");
  } else {
    const ivs = await prisma.interview.findMany({ where: { applicationId, kind: "HR" }, include: ivInclude, orderBy: { startsAt: "desc" } });
    const dtos = ivs.map(toInterviewDTO);
    const hrIv = dtos.find((i) => i.status === "Scheduled") ?? (evaluation?.interviewId ? dtos.find((i) => i.id === evaluation.interviewId) : undefined) ?? dtos[0];
    const block = decisionBlock({ id: app.id, stage: app.stage as Application["stage"], status: app.status as Application["status"], hrEvaluation: evaluation, decision: prev }, hrIv);
    if (block) throw new ApiError(409, block);
    if (!canDecide(viewer(user), hrIv)) throw new ApiError(403, `Only the HR responsible for this candidate's HR interview${hrIv?.responsibleName ? ` (${hrIv.responsibleName})` : ""} or an admin can make the final decision.`);
  }

  const at = stamp(new Date());
  const decision: FinalDecision = {
    outcome: input.outcome,
    notes: input.notes,
    at,
    by: user.name,
    byUserId: user.id,
    history: prev ? [...(prev.history ?? []), { outcome: prev.outcome, notes: prev.notes, at: prev.at, by: prev.by }] : [],
  };
  const stage = input.outcome === "Selected" ? "Offer" : input.outcome === "Rejected" ? "Rejected" : app.stage;
  const status = input.outcome === "Selected" ? "Selected" : input.outcome === "Rejected" ? "Rejected" : "On Hold";
  const note = `Final decision: ${input.outcome} — ${input.notes}`;
  return transaction(async (tx) => {
    const res = await tx.application.updateMany({
      where: { id: applicationId, stage: app.stage, status: app.status },
      data: { stage, status, decision: decision as unknown as Prisma.InputJsonValue, ...(input.outcome === "Rejected" && { rejectionReason: input.notes }) },
    });
    if (res.count === 0) throw new ApiError(409, "The application changed in the meantime. Reload and try again.");
    await tx.stageEvent.create({ data: { applicationId, stage, note, actor: user.name } });
    await audit(tx, user, `Final decision: ${input.outcome}`, `${app.candidate.name} · ${app.job.title}${prev ? ` (was ${prev.outcome})` : ""}`, { candidateId: app.candidateId, applicationId, ip });
    return toApplication(await tx.application.findUniqueOrThrow({ where: { id: applicationId }, include: { history: true } }));
  });
}
