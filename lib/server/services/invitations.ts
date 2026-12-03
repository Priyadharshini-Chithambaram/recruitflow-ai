import "server-only";
import { ASSESSMENT_POOL_SIZE, pickPoolAssessment, type PoolPick } from "./assessments";
import { Prisma } from "@prisma/client";
import { SCREENING_THRESHOLD } from "@/lib/mock/logic";
import type { AssessmentResult as ResultDTO, AutoInviteOutcome, Invitation as InvitationDTO } from "@/lib/mock/types";
import { OPEN_INVITATION_STATUSES, REISSUE_LIMIT, type InvitationCreateDTO, type ResultsQuery } from "@/lib/validation/portal";
import { prisma, transaction } from "../db";
import { qualified } from "../db-schema";
import { audit, type ExternalActor } from "../audit";
import { sendMail } from "../email";
import { invitationEmail } from "../email-templates";
import { ApiError } from "../errors";
import { log } from "../logger";
import { rateLimit } from "../rate-limit";
import type { SessionUser } from "../session";
import { hashToken, newInviteToken, sealToken, tokenHint, unsealToken } from "../tokens";
import { candidateFacingName } from "@/lib/assessment-name";
import { lockInvitation, sweepOverdue } from "./attempts";
import { stamp } from "./candidates";

type Tx = Prisma.TransactionClient;
type Actor = SessionUser | ExternalActor;
const OPEN = OPEN_INVITATION_STATUSES as string[];
/** Auto-invitations use these defaults (HR can still create a manual invitation with other values). */
/** Every assessment link (automatic, manual or re-sent) works for 24 hours from when it is issued. */
export const LINK_TTL_HOURS = 24;
const linkExpiry = () => new Date(Date.now() + LINK_TTL_HOURS * 3_600_000);
/** A "Sending" claim older than this is considered abandoned (crashed process) and may be retried. */
const CLAIM_STALE_MS = 5 * 60_000;
/** Manual resend / retry cool-down after a confirmed delivery, so double clicks can't send twice. */
const RESEND_COOLDOWN_MS = 60_000;
const AUTO_ACTOR: ExternalActor = { label: "Automatic invitation" };

/* --------------------------------- mapping --------------------------------- */
const invSelect = {
  id: true,
  tokenHint: true,
  applicationId: true,
  assessmentId: true,
  status: true,
  sentAt: true,
  expiresAt: true,
  startedAt: true,
  submittedAt: true,
  durationMin: true,
  deliveryError: true,
  deliveryStatus: true,
  lastSentAt: true,
  sendCount: true,
  tokenSealed: true,
  auto: true,
  revokedReason: true,
  application: { select: { candidateId: true } },
  assessment: { select: { duration: true } },
  attempt: { select: { status: true, deadlineAt: true, scoringError: true } },
} satisfies Prisma.InvitationSelect;
type InvRow = Prisma.InvitationGetPayload<{ select: typeof invSelect }>;

export function toInvitation(i: InvRow): InvitationDTO {
  return {
    id: i.id,
    tokenHint: i.tokenHint,
    applicationId: i.applicationId,
    candidateId: i.application.candidateId,
    assessmentId: i.assessmentId,
    status: i.status as InvitationDTO["status"],
    sentAt: stamp(i.sentAt),
    expiresAt: stamp(i.expiresAt),
    startedAt: i.startedAt ? stamp(i.startedAt) : undefined,
    submittedAt: i.submittedAt ? stamp(i.submittedAt) : undefined,
    durationMin: i.durationMin ?? i.assessment.duration,
    delivery: i.deliveryStatus as InvitationDTO["delivery"],
    deliveryError: i.deliveryError ?? undefined,
    sendCount: i.sendCount,
    lastSentAt: i.lastSentAt ? stamp(i.lastSentAt) : undefined,
    // The sealed token itself never leaves the server: HR only learns whether a same-link retry is possible.
    canRetrySameLink: !!i.tokenSealed && (i.status === "Pending" || i.status === "Sent") && i.deliveryStatus !== "Sent",
    auto: i.auto,
    revokedReason: i.revokedReason ?? undefined,
    attemptStatus: (i.attempt?.status as InvitationDTO["attemptStatus"]) ?? "Not Started",
    deadlineAt: i.attempt ? stamp(i.attempt.deadlineAt) : undefined,
    scoringError: i.attempt?.scoringError ?? undefined,
  };
}

type ResultRow = Prisma.AssessmentResultGetPayload<{ include: { application: { select: { candidateId: true } } } }>;
export function toResult(r: ResultRow, opts: { withAnswers: boolean }): ResultDTO {
  return {
    id: r.id,
    invitationId: r.invitationId ?? undefined,
    applicationId: r.applicationId,
    candidateId: r.application.candidateId,
    assessmentId: r.assessmentId,
    answers: opts.withAnswers ? (r.answers as Record<string, number>) : {},
    code: r.code as Record<string, string>,
    codingTests: r.codingTests as Record<string, boolean[]>,
    sections: r.sections as unknown as ResultDTO["sections"],
    objectiveScore: r.objectiveScore,
    codingScore: r.codingScore,
    overall: r.overall,
    passed: r.passed,
    passScore: r.passScore,
    skillScores: r.skillScores as Record<string, number>,
    submittedAt: stamp(r.submittedAt),
    timeTakenMin: r.timeTakenMin,
    seeded: r.seeded || undefined,
  };
}

/** Store hydration: HR gets every invitation and result; interviewers get results (without chosen answers) for candidates they can see. */
export async function invitationWorkspace(user: SessionUser) {
  await sweepOverdue();
  if (user.role === "interviewer") {
    const results = await prisma.assessmentResult.findMany({
      // Only results of applications this interviewer is assigned to interview.
      where: { application: { interviews: { some: { interviewerId: user.interviewerId ?? "__none__" } } } },
      include: { application: { select: { candidateId: true } } },
      orderBy: { submittedAt: "asc" },
    });
    return { invitations: [] as InvitationDTO[], results: results.map((r) => toResult(r, { withAnswers: false })) };
  }
  const [invs, results] = await Promise.all([
    prisma.invitation.findMany({ select: invSelect, orderBy: { sentAt: "asc" } }),
    prisma.assessmentResult.findMany({ include: { application: { select: { candidateId: true } } }, orderBy: { submittedAt: "asc" } }),
  ]);
  return { invitations: invs.map(toInvitation), results: results.map((r) => toResult(r, { withAnswers: true })) };
}

export async function listInvitations(filter: { applicationId?: string; assessmentId?: string }) {
  await sweepOverdue();
  const rows = await prisma.invitation.findMany({ where: { applicationId: filter.applicationId, assessmentId: filter.assessmentId }, select: invSelect, orderBy: { sentAt: "desc" } });
  return rows.map(toInvitation);
}

/* --------------------------------- delivery --------------------------------- */
export const inviteLink = (origin: string, token: string) => `${origin.replace(/\/$/, "")}/candidate/assessment/${token}`;

export type Delivery = { sent: true; attempts: number } | { sent: false; error: string; attempts: number; skipped?: boolean };

/**
 * Email the link for an existing invitation. Creation and delivery are separate steps: a failure here
 * never creates another invitation, and a retry reuses the same token (kept sealed until delivered).
 *
 * Exactly-once: an atomic claim (deliveryStatus → "Sending") is taken first, so concurrent retries,
 * repeated screenings or double clicks can't send the same invitation twice. The token is only in
 * memory; the outbox row stores the email with the link withheld.
 */
export async function deliverInvitation(actor: Actor, invitationId: string, token: string, origin: string, ip?: string | null): Promise<Delivery> {
  const now = new Date();
  const claim = await prisma.invitation.updateMany({
    where: {
      id: invitationId,
      tokenHash: hashToken(token), // only the current link can be delivered
      status: { in: ["Pending", "Sent"] },
      expiresAt: { gt: now },
      OR: [{ deliveryStatus: { in: ["Not sent", "Failed"] } }, { deliveryStatus: "Sending", deliveryClaimedAt: { lt: new Date(now.getTime() - CLAIM_STALE_MS) } }],
    },
    data: { deliveryStatus: "Sending", deliveryClaimedAt: now },
  });
  if (claim.count === 0) {
    const cur = await prisma.invitation.findUnique({ where: { id: invitationId }, select: { deliveryStatus: true, status: true, expiresAt: true } });
    const why = !cur
      ? "The invitation no longer exists."
      : cur.deliveryStatus === "Sending"
        ? "This invitation email is already being sent."
        : cur.deliveryStatus === "Sent"
          ? "This invitation email was already delivered."
          : cur.expiresAt <= now
            ? "The invitation has expired."
            : `The invitation is ${cur.status}.`;
    return { sent: false, skipped: true, error: why, attempts: 0 };
  }

  const inv = await prisma.invitation.findUniqueOrThrow({
    where: { id: invitationId },
    select: {
      expiresAt: true,
      durationMin: true,
      applicationId: true,
      application: { select: { candidateId: true, candidate: { select: { name: true, email: true } }, job: { select: { title: true } } } },
      assessment: { select: { name: true, duration: true, _count: { select: { questions: true, challenges: true } } } },
    },
  });
  const c = inv.application.candidate;
  const content = (link: string) =>
    invitationEmail({
      candidateName: c.name,
      jobTitle: inv.application.job.title,
      assessmentName: candidateFacingName(inv.assessment.name),
      durationMin: inv.durationMin ?? inv.assessment.duration,
      questionCount: inv.assessment._count.questions + inv.assessment._count.challenges,
      expiresAt: `${stamp(inv.expiresAt)} IST`,
      link,
    });
  const mail = content(inviteLink(origin, token));
  const target = { candidateId: inv.application.candidateId, applicationId: inv.applicationId, ip };
  await prisma.$transaction((tx) => audit(tx, actor, "Assessment invitation email delivery attempt", `${c.name} · ${inv.assessment.name} · link ${tokenHint(token)}`, target));

  let res: Awaited<ReturnType<typeof sendMail>>;
  try {
    res = await sendMail({ to: c.email, subject: mail.subject, text: mail.text, html: mail.html });
  } catch (e) {
    res = { ok: false, error: "Email could not be sent (unexpected error).", transient: true, attempts: 1 };
    log.error("invitation email crashed", { invitationId, err: e instanceof Error ? e.name : "unknown" });
  }
  const stored = content("[link withheld: invitation links are not stored]");
  await transaction(async (tx) => {
    await tx.emailOutbox.create({
      data: { to: c.email, subject: stored.subject, text: stored.text, invitationId, status: res.ok ? "Sent" : "Failed", attempts: res.attempts, lastError: res.ok ? null : res.error, sentAt: res.ok ? new Date() : null },
    });
    await tx.invitation.update({
      where: { id: invitationId },
      data: res.ok
        ? { sendCount: { increment: res.attempts }, lastSentAt: new Date(), deliveryError: null, deliveryStatus: "Sent", deliveryClaimedAt: null, tokenSealed: null }
        : { sendCount: { increment: res.attempts }, deliveryError: res.error, deliveryStatus: "Failed", deliveryClaimedAt: null },
    });
    // Pending → Sent only on confirmed delivery, and only if nothing else changed the status meanwhile.
    if (res.ok) await tx.invitation.updateMany({ where: { id: invitationId, status: "Pending" }, data: { status: "Sent" } });
    await audit(
      tx,
      actor,
      res.ok ? "Sent assessment invitation email" : "Assessment invitation email failed",
      `${c.name} · ${inv.assessment.name}${res.ok ? ` (attempt${res.attempts > 1 ? `s: ${res.attempts}` : ": 1"})` : `: ${res.error}`}`,
      target,
    );
    if (res.ok) {
      await audit(tx, actor, "Assessment invitation status changed", `${c.name} · ${inv.assessment.name}: Pending → Sent`, target);
    } else {
      await tx.notification.create({
        data: {
          audience: "hr",
          kind: "assessment_invite",
          type: "error",
          title: "Assessment invitation email failed",
          body: `${c.name} (${inv.application.job.title}): ${res.error} Open the profile to retry.`,
          link: `/hr/candidates/${inv.application.candidateId}`,
        },
      });
    }
  });
  log[res.ok ? "info" : "warn"]("invitation email", { invitationId, ok: res.ok, attempts: res.attempts, ...(res.ok ? {} : { error: res.error }) });
  return res.ok ? { sent: true, attempts: res.attempts } : { sent: false, error: res.error, attempts: res.attempts };
}

/* --------------------------------- creation --------------------------------- */
async function revokeInTx(tx: Tx, inv: { id: string; status: string }, reason: string) {
  await tx.invitation.update({ where: { id: inv.id }, data: { status: "Revoked", revokedAt: new Date(), revokedReason: reason, tokenSealed: null } });
  // An attempt in progress is closed without a score; its saved answers stay for the record.
  await tx.assessmentAttempt.updateMany({ where: { invitationId: inv.id, status: "In Progress" }, data: { status: "Expired" } });
}

/** New invitation row: fresh token, only its hash (lookup) and a sealed copy (delivery retries) are stored. */
async function insertInvitation(tx: Tx, data: { applicationId: string; assessmentId: string; durationMin: number; createdById: string | null; auto: boolean }) {
  const token = newInviteToken();
  const inv = await tx.invitation.create({
    data: {
      tokenHash: hashToken(token),
      tokenHint: tokenHint(token),
      tokenSealed: sealToken(token),
      applicationId: data.applicationId,
      assessmentId: data.assessmentId,
      status: "Pending",
      deliveryStatus: "Not sent",
      expiresAt: linkExpiry(),
      durationMin: data.durationMin,
      createdById: data.createdById,
      auto: data.auto,
    },
    select: { id: true },
  });
  return { id: inv.id, token };
}

export async function createInvitation(user: SessionUser, input: InvitationCreateDTO, origin: string, ip?: string | null) {
  const rl = await rateLimit(`invite:${user.id}`, 60, 600);
  if (!rl.ok) throw new ApiError(429, "Too many invitations in a short time. Try again in a few minutes.");
  let created: { id: string; token: string };
  try {
    created = await transaction(async (tx) => {
      const app = await tx.application.findUnique({ where: { id: input.applicationId }, select: { id: true, stage: true, jobId: true, candidateId: true, candidate: { select: { name: true } } } });
      if (!app) throw new ApiError(404, "Application not found");
      const asm = await tx.assessment.findUnique({ where: { id: input.assessmentId }, select: { id: true, name: true, status: true, jobId: true, duration: true, _count: { select: { questions: true, challenges: true } } } });
      if (!asm) throw new ApiError(404, "Assessment not found");
      if (asm.jobId !== app.jobId) throw new ApiError(400, "This assessment belongs to a different job than the application.");
      if (asm.status !== "Active") throw new ApiError(409, "The assessment must be Active before candidates can be invited.");
      if (!asm._count.questions && !asm._count.challenges) throw new ApiError(409, "The assessment has no questions.");
      // Server-side eligibility: only applications in the Assessment stage (passed screening, or moved there by HR with a reason).
      if (app.stage !== "Assessment") throw new ApiError(409, `The application is in ${app.stage}, not the Assessment stage.`);

      const open = await tx.invitation.findFirst({ where: { applicationId: app.id, assessmentId: asm.id, status: { in: OPEN } }, select: { id: true, status: true } });
      if (open && !input.replace) throw new ApiError(409, `This candidate already has an open invitation (${open.status}) for this assessment. Resend it, or create a replacement.`, { invitationId: open.id });
      if (open) {
        await lockInvitation(tx, open.id);
        await revokeInTx(tx, open, "Replaced by a new invitation");
        await audit(tx, user, "Revoked assessment invitation", `${app.candidate.name} · ${asm.name} (replaced)`, { candidateId: app.candidateId, applicationId: app.id, ip });
      }
      const inv = await insertInvitation(tx, { applicationId: app.id, assessmentId: asm.id, durationMin: input.durationMin ?? asm.duration, createdById: user.id, auto: false });
      await tx.stageEvent.create({ data: { applicationId: app.id, stage: "Assessment", note: `Assessment invitation created (${asm.name})`, actor: user.name } });
      await audit(tx, user, "Created assessment invitation", `${app.candidate.name} · ${asm.name} · link valid ${LINK_TTL_HOURS} hours`, { candidateId: app.candidateId, applicationId: app.id, ip });
      return inv;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ApiError(409, "Another invitation for this candidate and assessment was just created.");
    throw e;
  }
  const link = inviteLink(origin, created.token);
  const delivery = await deliverInvitation(user, created.id, created.token, origin, ip);
  const inv = await prisma.invitation.findUniqueOrThrow({ where: { id: created.id }, select: invSelect });
  // The link is returned once, to the HR user who created it, so it can be shared when email isn't available.
  return { invitation: toInvitation(inv), link, delivery };
}

/* ------------------------- automatic invitation after screening ------------------------- */
export type { AutoInviteOutcome };

async function recordOutcome(applicationId: string, o: AutoInviteOutcome) {
  await prisma.application.update({ where: { id: applicationId }, data: { autoInvite: o as unknown as Prisma.InputJsonValue } });
}

/**
 * Called after screening. Eligibility is re-checked here on the server from the stored screening
 * result (decision Eligible and score ≥ SCREENING_THRESHOLD, application in Assessment). Idempotent:
 * if the application already has ANY invitation, nothing new is created or sent. Concurrent calls are
 * serialised by a row lock on the application, and the partial unique index `invitation_one_open`
 * backs that up. Never throws for business reasons: the outcome (and why) is stored on the application.
 */
export async function autoInviteAfterScreening(user: SessionUser, applicationId: string, origin: string, ip?: string | null): Promise<AutoInviteOutcome> {
  const at = stamp(new Date());
  const notInvited = async (reason: string, candidate: { id: string; name: string }, notifyHr = true): Promise<AutoInviteOutcome> => {
    const o: AutoInviteOutcome = { outcome: "Not invited", reason, at };
    await recordOutcome(applicationId, o);
    await transaction(async (tx) => {
      await audit(tx, AUTO_ACTOR, "Assessment invitation not sent", `${candidate.name}: ${reason}`, { candidateId: candidate.id, applicationId, ip });
      if (notifyHr) await tx.notification.create({ data: { audience: "hr", kind: "assessment_invite", type: "warning", title: "Eligible candidate not invited", body: `${candidate.name}: ${reason}`, link: `/hr/candidates/${candidate.id}` } });
    });
    return o;
  };

  // Cheap pre-check before the (slow) assessment generation: only eligible, not-yet-invited candidates.
  const pre = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { stage: true, match: true, jobId: true, screening: true, candidate: { select: { id: true, name: true } }, _count: { select: { invitations: true } } },
  });
  if (!pre) throw new ApiError(404, "Application not found");
  let picked: PoolPick | null = null;
  const preEligible = (pre.screening as { decision?: string } | null)?.decision === "Eligible" && (pre.match ?? 0) >= SCREENING_THRESHOLD;
  if (preEligible && pre.stage === "Assessment" && pre._count.invitations === 0) {
    try {
      picked = await pickPoolAssessment(user, pre.jobId, ip);
    } catch (e) {
      return notInvited(e instanceof ApiError ? e.message : "No assessment could be prepared for this job.", pre.candidate);
    }
  }

  let created: { id: string; token: string; assessmentId: string } | null = null;
  let early: (AutoInviteOutcome & { notify?: boolean }) | null = null;
  try {
    early = await transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM ${Prisma.raw(qualified("Application"))} WHERE "id" = ${applicationId} FOR UPDATE`;
      const app = await tx.application.findUnique({
        where: { id: applicationId },
        select: { id: true, stage: true, match: true, screening: true, jobId: true, candidateId: true, candidate: { select: { name: true } }, invitations: { select: { id: true, status: true }, take: 1, orderBy: { sentAt: "desc" } } },
      });
      if (!app) throw new ApiError(404, "Application not found");
      const decision = (app.screening as { decision?: string; score?: number } | null)?.decision;
      const eligible = decision === "Eligible" && (app.match ?? 0) >= SCREENING_THRESHOLD;
      if (!eligible) return { outcome: "Not eligible", reason: `Screening ${app.match ?? 0}% is below the ${SCREENING_THRESHOLD}% threshold.`, at } satisfies AutoInviteOutcome;
      if (app.stage !== "Assessment") return { outcome: "Not invited", reason: `The application is in ${app.stage}, not Assessment.`, at } satisfies AutoInviteOutcome;
      if (app.invitations.length) {
        // Idempotency: a repeated screening / retry never creates a second invitation.
        return { outcome: "Not invited", reason: `An invitation already exists (${app.invitations[0].status}); no new one was created.`, invitationId: app.invitations[0].id, at } satisfies AutoInviteOutcome;
      }
      const asm = picked ? await tx.assessment.findFirst({ where: { id: picked.id, jobId: app.jobId, status: "Active" }, select: { id: true, name: true, duration: true } }) : null;
      if (!asm) return { outcome: "Not invited" as const, reason: "No Active assessment is available for this job. Create one, then invite the candidate manually.", at, notify: true };
      const inv = await insertInvitation(tx, { applicationId: app.id, assessmentId: asm.id, durationMin: asm.duration, createdById: user.id, auto: true });
      const how = picked!.generated ? `newly generated, pool ${picked!.poolSize}/${ASSESSMENT_POOL_SIZE}` : `picked at random from ${picked!.poolSize} in the pool`;
      await tx.stageEvent.create({ data: { applicationId: app.id, stage: "Assessment", note: `Assessment invitation created automatically (${asm.name} — ${how})`, actor: AUTO_ACTOR.label } });
      await audit(tx, AUTO_ACTOR, "Created assessment invitation", `${app.candidate.name} · ${asm.name} (${how}) · automatic after screening ${app.match}% · link valid ${LINK_TTL_HOURS} hours`, { candidateId: app.candidateId, applicationId: app.id, ip });
      created = { ...inv, assessmentId: asm.id };
      return null as (AutoInviteOutcome & { notify?: boolean }) | null;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { outcome: "Not invited", reason: "Another invitation for this application was created at the same moment.", at };
    }
    throw e;
  }

  if (early) {
    const cand = await prisma.application.findUniqueOrThrow({ where: { id: applicationId }, select: { candidate: { select: { id: true, name: true } } } });
    if (early.outcome === "Not eligible") {
      await recordOutcome(applicationId, early);
      return early;
    }
    if (early.invitationId) {
      // Already invited: keep the original outcome on record; don't notify or overwrite it.
      return early;
    }
    return notInvited(early.reason!, cand.candidate, !!early.notify);
  }

  const c = created as unknown as { id: string; token: string; assessmentId: string };
  const delivery = await deliverInvitation(AUTO_ACTOR, c.id, c.token, origin, ip);
  const o: AutoInviteOutcome = {
    outcome: "Invited",
    invitationId: c.id,
    assessmentId: c.assessmentId,
    delivery: delivery.sent ? "Sent" : "Failed",
    ...(delivery.sent ? {} : { deliveryError: delivery.error }),
    at,
  };
  await recordOutcome(applicationId, o);
  return o;
}

/* --------------------------------- HR actions --------------------------------- */
const openForDelivery = async (tx: Tx, id: string) => {
  await lockInvitation(tx, id);
  const inv = await tx.invitation.findUnique({
    where: { id },
    select: { status: true, expiresAt: true, applicationId: true, deliveryStatus: true, deliveryClaimedAt: true, lastSentAt: true, tokenSealed: true, application: { select: { candidateId: true, candidate: { select: { name: true } } } }, assessment: { select: { name: true, status: true } } },
  });
  if (!inv) throw new ApiError(404, "Invitation not found");
  if (inv.status === "Started") throw new ApiError(409, "The candidate has already started the assessment.");
  if (inv.status !== "Pending" && inv.status !== "Sent") throw new ApiError(409, `The invitation is ${inv.status}. Create a new invitation instead.`);
  if (inv.expiresAt < new Date()) throw new ApiError(409, "The invitation has expired. Create a new invitation instead.");
  if (inv.assessment.status !== "Active") throw new ApiError(409, "The assessment is no longer Active.");
  if (inv.deliveryStatus === "Sending" && inv.deliveryClaimedAt && Date.now() - inv.deliveryClaimedAt.getTime() < CLAIM_STALE_MS) {
    throw new ApiError(409, "This invitation email is being sent right now. Wait a moment and reload.");
  }
  return inv;
};

/**
 * Retry a FAILED delivery with the SAME link (the token was kept sealed until delivery). No new
 * invitation and no new token. Refused once delivered: use Resend for a fresh link.
 */
export async function retryInvitationEmail(user: SessionUser, id: string, origin: string, ip?: string | null) {
  const rl = await rateLimit(`invite:${user.id}`, 60, 600);
  if (!rl.ok) throw new ApiError(429, "Too many invitation emails in a short time. Try again in a few minutes.");
  const token = await transaction(async (tx) => {
    const inv = await openForDelivery(tx, id);
    if (inv.deliveryStatus === "Sent") throw new ApiError(409, "This invitation email was already delivered. Use Resend to issue a new link.");
    const t = unsealToken(inv.tokenSealed);
    if (!t) throw new ApiError(409, "The original link can't be recovered for this invitation. Use Resend to issue a new link.");
    await audit(tx, user, "Retried assessment invitation email", `${inv.application.candidate.name} · ${inv.assessment.name} (same link)`, { candidateId: inv.application.candidateId, applicationId: inv.applicationId, ip });
    return t;
  });
  const delivery = await deliverInvitation(user, id, token, origin, ip);
  return { invitation: toInvitation(await prisma.invitation.findUniqueOrThrow({ where: { id }, select: invSelect })), delivery };
}

/** Resend: issues a NEW link (the old one stops working) and emails it. Guarded against double sends. */
export async function resendInvitation(user: SessionUser, id: string, origin: string, ip?: string | null) {
  const rl = await rateLimit(`invite:${user.id}`, 60, 600);
  if (!rl.ok) throw new ApiError(429, "Too many invitations in a short time. Try again in a few minutes.");
  const token = newInviteToken();
  await transaction(async (tx) => {
    const inv = await openForDelivery(tx, id);
    if (inv.lastSentAt && Date.now() - inv.lastSentAt.getTime() < RESEND_COOLDOWN_MS) throw new ApiError(429, "The invitation email was sent less than a minute ago. Wait before resending.");
    await tx.invitation.update({ where: { id }, data: { tokenHash: hashToken(token), tokenHint: tokenHint(token), tokenSealed: sealToken(token), status: "Pending", deliveryStatus: "Not sent", deliveryClaimedAt: null, expiresAt: linkExpiry() } });
    await audit(tx, user, "Resent assessment invitation", `${inv.application.candidate.name} · ${inv.assessment.name} (new link issued, previous link disabled)`, { candidateId: inv.application.candidateId, applicationId: inv.applicationId, ip });
    if (inv.status !== "Pending") await audit(tx, user, "Assessment invitation status changed", `${inv.application.candidate.name} · ${inv.assessment.name}: ${inv.status} → Pending (new link)`, { candidateId: inv.application.candidateId, applicationId: inv.applicationId, ip });
  });
  const link = inviteLink(origin, token);
  const delivery = await deliverInvitation(user, id, token, origin, ip);
  return { invitation: toInvitation(await prisma.invitation.findUniqueOrThrow({ where: { id }, select: invSelect })), link, delivery };
}

export async function revokeInvitation(user: SessionUser, id: string, reason: string, ip?: string | null) {
  return transaction(async (tx) => {
    await lockInvitation(tx, id);
    const inv = await tx.invitation.findUnique({ where: { id }, select: { id: true, status: true, applicationId: true, application: { select: { candidateId: true, candidate: { select: { name: true } } } }, assessment: { select: { name: true } } } });
    if (!inv) throw new ApiError(404, "Invitation not found");
    if (!OPEN.includes(inv.status)) throw new ApiError(409, `The invitation is already ${inv.status}.`);
    await revokeInTx(tx, inv, reason);
    await audit(tx, user, "Revoked assessment invitation", `${inv.application.candidate.name} · ${inv.assessment.name}${inv.status === "Started" ? " (attempt in progress was closed without a score)" : ""}: ${reason}`, {
      candidateId: inv.application.candidateId,
      applicationId: inv.applicationId,
      ip,
    });
    return toInvitation(await tx.invitation.findUniqueOrThrow({ where: { id }, select: invSelect }));
  });
}

/* --------------------------------- results --------------------------------- */
const minutesBetween = (a: Date, b: Date) => Math.max(1, Math.ceil((b.getTime() - a.getTime()) / 60000));

export type ResultRowDTO = {
  invitationId: string;
  tokenHint: string;
  candidateId: string;
  candidateName: string;
  applicationId: string;
  jobId: string;
  jobTitle: string;
  assessmentId: string;
  assessmentName: string;
  invitationStatus: string;
  attemptStatus: string;
  invitedAt: string;
  startedAt: string | null;
  submittedAt: string | null;
  timeTakenMin: number | null;
  obtainedMarks: number | null;
  maxMarks: number | null;
  percentage: number | null;
  passScore: number;
  passed: boolean | null;
  correct: number | null;
  incorrect: number | null;
  unanswered: number | null;
  scoringError: string | null;
  seeded: boolean;
};

const resultInclude = {
  application: { select: { id: true, candidateId: true, candidate: { select: { name: true } }, job: { select: { id: true, title: true } } } },
  assessment: { select: { id: true, name: true, passScore: true } },
  attempt: true,
  result: true,
} satisfies Prisma.InvitationInclude;
type FullInv = Prisma.InvitationGetPayload<{ include: typeof resultInclude }>;

function toResultRow(i: FullInv): ResultRowDTO {
  const a = i.attempt;
  const r = i.result;
  const started = a?.startedAt ?? i.startedAt;
  const submitted = a?.submittedAt ?? i.submittedAt ?? r?.submittedAt ?? null;
  return {
    invitationId: i.id,
    tokenHint: i.tokenHint,
    candidateId: i.application.candidateId,
    candidateName: i.application.candidate.name,
    applicationId: i.application.id,
    jobId: i.application.job.id,
    jobTitle: i.application.job.title,
    assessmentId: i.assessment.id,
    assessmentName: i.assessment.name,
    invitationStatus: i.status,
    attemptStatus: a?.status ?? (r ? "Submitted" : "Not Started"),
    invitedAt: stamp(i.sentAt),
    startedAt: started ? stamp(started) : null,
    submittedAt: submitted ? stamp(submitted) : null,
    timeTakenMin: r?.timeTakenMin ?? (started && submitted ? minutesBetween(started, submitted) : null),
    obtainedMarks: a?.obtainedMarks ?? null,
    maxMarks: a?.maxMarks ?? null,
    percentage: a?.percentage ?? r?.overall ?? null,
    passScore: a?.passScore ?? r?.passScore ?? i.assessment.passScore,
    passed: a?.passed ?? r?.passed ?? null,
    correct: a?.correctCount ?? null,
    incorrect: a?.incorrectCount ?? null,
    unanswered: a?.unansweredCount ?? null,
    scoringError: a?.scoringError ?? null,
    seeded: r?.seeded ?? false,
  };
}

export async function listResults(q: ResultsQuery) {
  await sweepOverdue();
  const where: Prisma.InvitationWhereInput = {
    assessmentId: q.assessmentId,
    status: q.status,
    application: { jobId: q.jobId, ...(q.q && { candidate: { name: { contains: q.q, mode: "insensitive" } } }) },
    ...(q.outcome === "passed" && { result: { passed: true } }),
    ...(q.outcome === "failed" && { result: { passed: false } }),
    ...(q.outcome === "pending" && { result: null }),
  };
  const rows = (await prisma.invitation.findMany({ where, include: resultInclude, take: 500, orderBy: { sentAt: "desc" } })).map(toResultRow);
  const dir = q.dir === "asc" ? 1 : -1;
  const key: Record<ResultsQuery["sort"], (r: ResultRowDTO) => string | number> = {
    invited: (r) => r.invitedAt,
    submitted: (r) => r.submittedAt ?? "",
    score: (r) => r.percentage ?? -1,
    name: (r) => r.candidateName.toLowerCase(),
  };
  return rows.sort((a, b) => (key[q.sort](a) > key[q.sort](b) ? dir : key[q.sort](a) < key[q.sort](b) ? -dir : 0));
}

/** HR-only detail with per-question review (answer keys included) and the audit trail for the application. */
export async function resultDetail(invitationId: string) {
  await sweepOverdue();
  const i = await prisma.invitation.findUnique({ where: { id: invitationId }, include: resultInclude });
  if (!i) throw new ApiError(404, "Invitation not found");
  const a = i.attempt;
  const answers = ((a?.answers ?? i.result?.answers ?? {}) as Record<string, number>) || {};
  const qIds = a?.questionIds ?? Object.keys(answers);
  const cIds = a?.challengeIds ?? Object.keys((i.result?.codingTests ?? {}) as object);
  const [qs, chs, history] = await Promise.all([
    prisma.question.findMany({ where: { id: { in: qIds } }, select: { id: true, text: true, category: true, options: true, answer: true, skill: true, difficulty: true } }),
    prisma.challenge.findMany({ where: { id: { in: cIds } }, select: { id: true, title: true, starter: true } }),
    prisma.auditLog.findMany({ where: { applicationId: i.applicationId, action: { contains: "ssessment" } }, orderBy: { at: "asc" }, take: 100, select: { at: true, actor: true, action: true, target: true } }),
  ]);
  const byQ = new Map(qs.map((q) => [q.id, q]));
  const code = (a?.code ?? i.result?.code ?? {}) as Record<string, string>;
  const codingTests = (i.result?.codingTests ?? {}) as Record<string, boolean[]>;
  return {
    summary: toResultRow(i),
    deadlineAt: a ? stamp(a.deadlineAt) : null,
    durationMin: a?.durationMin ?? i.durationMin,
    categoryScores: (a?.categoryScores as unknown[] | null) ?? (i.result?.sections as unknown[] | null) ?? [],
    skillScores: (i.result?.skillScores ?? {}) as Record<string, number>,
    questions: qIds.flatMap((id) => {
      const q = byQ.get(id);
      if (!q) return [];
      const chosen = typeof answers[id] === "number" ? answers[id] : null;
      return [{ id, text: q.text, category: q.category, difficulty: q.difficulty, skill: q.skill, options: q.options, correctAnswer: q.answer, chosen, outcome: chosen === null ? "Unanswered" : chosen === q.answer ? "Correct" : "Incorrect" }];
    }),
    coding: chs.map((c) => ({ id: c.id, title: c.title, code: code[c.id] ?? c.starter, checks: codingTests[c.id] ?? [] })),
    codingEvaluator: i.result?.codingEvaluator ?? "heuristic",
    history: history.map((h) => ({ at: stamp(h.at), actor: h.actor, action: h.action, target: h.target })),
  };
}

/* ------------------------- resend invite / reset assessment ------------------------- */
// REISSUE_LIMIT (shared with the client) lives in lib/validation/portal.ts.
export type ReissueKind = "resend" | "reset";

/**
 * HR gives the candidate a NEW assessment (new questions + coding from the job's pool, preferring one
 * they haven't had) with a new 24-hour link. Any open invitation is revoked first.
 *  - resend: the candidate hasn't completed the current assessment (not opened, expired, email failed).
 *  - reset:  the candidate completed it without passing; they retake with a different assessment.
 * Refused once the candidate has passed, during an attempt, at Offer/Hired, or after REISSUE_LIMIT uses.
 * A rejected application is moved back to the Assessment stage (recorded in its history).
 */
export async function reissueAssessment(user: SessionUser, applicationId: string, kind: ReissueKind, origin: string, ip?: string | null) {
  const rl = await rateLimit(`invite:${user.id}`, 60, 600);
  if (!rl.ok) throw new ApiError(429, "Too many invitations in a short time. Try again in a few minutes.");
  const label = kind === "resend" ? "Resend invite" : "Reset assessment";

  const check = (app: { stage: string; inviteResends: number; assessmentResets: number; invitations: { status: string }[]; results: { passed: boolean }[] }) => {
    const used = kind === "resend" ? app.inviteResends : app.assessmentResets;
    if (app.results[0]?.passed) throw new ApiError(409, "This candidate passed the assessment, so it can't be re-sent or reset.");
    if (app.stage === "Offer" || app.stage === "Hired") throw new ApiError(409, `The application is at ${app.stage}.`);
    if (used >= REISSUE_LIMIT) throw new ApiError(409, `${label} has already been used ${REISSUE_LIMIT} times for this candidate.`);
    const latest = app.invitations[0];
    if (latest?.status === "Started") throw new ApiError(409, "The candidate is taking the assessment right now.");
    if (kind === "resend" && latest?.status === "Completed") throw new ApiError(409, "The candidate already completed the assessment. Use Reset assessment to let them retake it.");
    if (kind === "reset" && latest?.status !== "Completed") throw new ApiError(409, "The candidate hasn't completed an assessment yet. Use Resend invite instead.");
    return used;
  };
  const appSelect = {
    id: true, stage: true, jobId: true, candidateId: true, inviteResends: true, assessmentResets: true,
    candidate: { select: { name: true } },
    invitations: { select: { id: true, status: true, assessmentId: true }, orderBy: { sentAt: "desc" } },
    results: { select: { passed: true }, orderBy: { submittedAt: "desc" }, take: 1 },
  } satisfies Prisma.ApplicationSelect;

  const pre = await prisma.application.findUnique({ where: { id: applicationId }, select: appSelect });
  if (!pre) throw new ApiError(404, "Application not found");
  check(pre);
  // Slow (may generate with AI) — outside the transaction. Prefer an assessment this candidate hasn't had.
  const picked = await pickPoolAssessment(user, pre.jobId, ip, pre.invitations.map((i) => i.assessmentId));

  const created = await transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM ${Prisma.raw(qualified("Application"))} WHERE "id" = ${applicationId} FOR UPDATE`;
    const app = await tx.application.findUniqueOrThrow({ where: { id: applicationId }, select: appSelect });
    const used = check(app); // re-check under the lock (double clicks, two HR users)
    const asm = await tx.assessment.findFirst({ where: { id: picked.id, jobId: app.jobId, status: "Active" }, select: { id: true, name: true, duration: true } });
    if (!asm) throw new ApiError(409, "No Active assessment is available for this job.");
    for (const inv of app.invitations.filter((i) => OPEN.includes(i.status))) {
      await lockInvitation(tx, inv.id);
      await revokeInTx(tx, inv, `Replaced by ${label.toLowerCase()}`);
    }
    if (app.stage !== "Assessment") {
      await tx.application.update({ where: { id: app.id }, data: { stage: "Assessment", status: "In Progress", rejectionReason: null } });
      await tx.stageEvent.create({ data: { applicationId: app.id, stage: "Assessment", note: `Moved back to Assessment (${label.toLowerCase()})`, actor: user.name } });
    }
    const inv = await insertInvitation(tx, { applicationId: app.id, assessmentId: asm.id, durationMin: asm.duration, createdById: user.id, auto: false });
    const n = used + 1;
    await tx.application.update({ where: { id: app.id }, data: kind === "resend" ? { inviteResends: n } : { assessmentResets: n } });
    const how = picked.generated ? "newly generated" : "from the job's pool";
    await tx.stageEvent.create({ data: { applicationId: app.id, stage: "Assessment", note: `${label} (${n}/${REISSUE_LIMIT}): new assessment ${asm.name}, ${how}`, actor: user.name } });
    await audit(tx, user, kind === "resend" ? "Resent assessment invite (new assessment)" : "Reset assessment (retake)", `${app.candidate.name} · ${asm.name} (${how}) · ${n}/${REISSUE_LIMIT} · link valid ${LINK_TTL_HOURS} hours`, { candidateId: app.candidateId, applicationId: app.id, ip });
    return { ...inv, used: n, assessmentId: asm.id };
  });

  const link = inviteLink(origin, created.token);
  const delivery = await deliverInvitation(user, created.id, created.token, origin, ip);
  const inv = await prisma.invitation.findUniqueOrThrow({ where: { id: created.id }, select: invSelect });
  return { invitation: toInvitation(inv), link, delivery, used: created.used, limit: REISSUE_LIMIT, note: picked.note };
}
