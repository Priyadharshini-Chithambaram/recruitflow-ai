import "server-only";
import type { Prisma } from "@prisma/client";
import { departmentNamesFor, knownDepartment } from "@/lib/departments";
import type { JobApprovalDTO } from "@/lib/validation/job";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { jobApprovalEmail } from "../email-templates";
import { ApiError } from "../errors";
import type { SessionUser } from "../session";
import { stamp } from "./candidates";
import { deliverEmail, type MailOutcome } from "./outbox";
import { jobInclude, toJob } from "./jobs";

type Db = Prisma.TransactionClient | typeof prisma;

/** Names a job's department is stored under (catalogue name and older aliases). */
const deptNames = (department: string) => {
  const d = knownDepartment(department);
  return d ? departmentNamesFor(d.name) : [department];
};

/**
 * Who may approve a job: activated, active interviewer accounts whose profile has "Can approve jobs"
 * and is in the job's department. Approval authority never comes from experience or title.
 */
const approverWhere = (department: string): Prisma.UserWhereInput => ({
  role: "interviewer",
  active: true,
  passwordHash: { not: null },
  interviewer: { canApproveJobs: true, department: { in: deptNames(department), mode: "insensitive" } },
});

/** Eligible approvers for a department; the requester and the job's creator are left out (no self-approval). */
export async function listApprovers(actor: SessionUser, department: string, jobId?: string) {
  const job = jobId ? await prisma.job.findUnique({ where: { id: jobId }, select: { createdById: true } }) : null;
  const exclude = [actor.id, ...(job?.createdById ? [job.createdById] : [])];
  const users = await prisma.user.findMany({
    where: { ...approverWhere(department), id: { notIn: exclude } },
    select: { id: true, name: true, email: true, title: true, interviewer: { select: { department: true, experienceYears: true } } },
    orderBy: { name: "asc" },
  });
  const pending = await prisma.job.groupBy({ by: ["approverUserId"], where: { approvalStatus: "Pending", approverUserId: { in: users.map((u) => u.id) } }, _count: true });
  const load = new Map(pending.map((p) => [p.approverUserId, p._count]));
  return users.map((u) => ({ id: u.id, name: u.name, email: u.email, title: u.title, department: u.interviewer?.department ?? "", pending: load.get(u.id) ?? 0 }));
}

async function assertEligible(db: Db, userId: string, department: string) {
  const ok = await db.user.findFirst({ where: { id: userId, ...approverWhere(department) }, select: { id: true, name: true, email: true } });
  return ok;
}

const eventOf = (e: { action: string; actor: string; approver: string; note: string; at: Date }) => ({ action: e.action, actor: e.actor, approver: e.approver, note: e.note, at: stamp(e.at) });

export async function approvalHistory(user: SessionUser, jobId: string) {
  const job = await prisma.job.findUnique({ where: { id: jobId }, select: { approverUserId: true } });
  if (!job) throw new ApiError(404, "Job not found");
  if (user.role === "interviewer" && job.approverUserId !== user.id && !(await prisma.jobApprovalEvent.count({ where: { jobId, actorId: user.id } }))) throw new ApiError(404, "Job not found");
  const events = await prisma.jobApprovalEvent.findMany({ where: { jobId }, orderBy: { at: "asc" } });
  return events.map(eventOf);
}

/** Interviewer portal: job approvals assigned to me (pending first), with their history, and whether I may approve. */
export async function myJobApprovals(user: SessionUser) {
  const iv = user.interviewerId ? await prisma.interviewer.findUnique({ where: { id: user.interviewerId }, select: { canApproveJobs: true } }) : null;
  const decidedByMe = await prisma.jobApprovalEvent.findMany({ where: { actorId: user.id, action: { in: ["Approved", "Changes requested", "Rejected"] } }, select: { jobId: true }, distinct: ["jobId"] });
  const jobs = await prisma.job.findMany({
    where: { OR: [{ approverUserId: user.id }, { id: { in: decidedByMe.map((d) => d.jobId) } }] },
    include: { ...jobInclude, approvalEvents: { orderBy: { at: "asc" } } },
    orderBy: { updatedAt: "desc" },
    take: 100,
  });
  const rank = (s: string, mine: boolean) => (s === "Pending" && mine ? 0 : 1);
  return {
    canApprove: !!iv?.canApproveJobs,
    jobs: jobs
      .map((j) => ({ job: toJob(j), assignedToMe: j.approverUserId === user.id, events: j.approvalEvents.map(eventOf) }))
      .sort((a, b) => rank(a.job.approvalStatus, a.assignedToMe) - rank(b.job.approvalStatus, b.assignedToMe)),
  };
}

type Mail = { to: string; name: string; event: Parameters<typeof jobApprovalEmail>[0]["event"]; link: string };

/**
 * One approval action, atomically guarded on the state it was decided from.
 *   submit / withdraw  HR or admin (submit again = reassign while pending)
 *   approve / request_changes / reject  the assigned approver only
 *   override  admin only, with a reason
 * No one approves a job they created or asked approval for.
 */
export async function actOnJobApproval(user: SessionUser, jobId: string, input: JobApprovalDTO, origin: string, ip?: string | null) {
  const isStaff = user.role === "hr" || user.role === "admin";
  const mails: Mail[] = [];
  const jobLink = `${origin}/hr/jobs/${jobId}`;
  const approvalsLink = `${origin}/interviewer/dashboard#job-approvals`;

  await transaction(async (tx) => {
    const job = await tx.job.findUnique({ where: { id: jobId }, include: { approver: { select: { id: true, name: true, email: true } }, approvalRequestedBy: { select: { id: true, name: true, email: true, active: true } }, createdBy: { select: { id: true, name: true, email: true, active: true } } } });
    if (!job) throw new ApiError(404, "Job not found");
    const event = (action: string, note = "", approver = "") => tx.jobApprovalEvent.create({ data: { jobId, action, actorId: user.id, actor: user.name, approver, note } });
    /** Optimistic guard: nobody else changed the approval meanwhile. */
    const guarded = async (data: Prisma.JobUncheckedUpdateManyInput) => {
      const r = await tx.job.updateMany({ where: { id: jobId, approvalStatus: job.approvalStatus, approverUserId: job.approverUserId, status: job.status }, data });
      if (r.count === 0) throw new ApiError(409, "The job's approval changed in the meantime. Reload the page.");
    };
    /** HR to tell about the outcome: who asked, plus the creator if someone else. */
    const requesters = () => {
      const out = new Map<string, { email: string; name: string }>();
      for (const p of [job.approvalRequestedBy, job.createdBy]) if (p?.active && p.id !== user.id) out.set(p.id, { email: p.email, name: p.name });
      return [...out.values()];
    };

    switch (input.action) {
      case "submit": {
        if (!isStaff) throw new ApiError(403, "Only HR can submit a job for approval.");
        if (job.approvalStatus === "Approved") throw new ApiError(409, "This job is already approved.");
        if (job.status !== "Draft") throw new ApiError(409, "Only draft jobs can be submitted for approval.");
        if (input.approverUserId === user.id || input.approverUserId === job.createdById) throw new ApiError(400, "You can't approve your own job posting. Choose another approver.");
        const approver = await assertEligible(tx, input.approverUserId, job.department);
        if (!approver) throw new ApiError(409, `That person can't approve ${job.department} jobs. Choose an activated interviewer in ${job.department} with “Can approve jobs” enabled.`);
        if (job.approvalStatus === "Pending" && job.approverUserId === approver.id) throw new ApiError(409, `This job is already waiting for ${approver.name}.`);
        const reassigned = job.approvalStatus === "Pending" ? job.approver : null;
        await guarded({ approvalStatus: "Pending", approverUserId: approver.id, approvalRequestedById: user.id, approvalRequestedAt: new Date(), approvalDecidedAt: null, approvalNote: "" });
        await event(reassigned ? "Reassigned" : "Submitted", input.note, approver.name);
        await audit(tx, user, reassigned ? "Reassigned job approval" : "Submitted job for approval", `${job.title} → ${approver.name}${reassigned ? ` (was ${reassigned.name})` : ""}`, { ip });
        mails.push({ to: approver.email, name: approver.name, event: "requested", link: approvalsLink });
        if (reassigned && reassigned.id !== user.id) mails.push({ to: reassigned.email, name: reassigned.name, event: "withdrawn", link: approvalsLink });
        break;
      }
      case "withdraw": {
        if (!isStaff) throw new ApiError(403, "Only HR can withdraw an approval request.");
        if (job.approvalStatus !== "Pending") throw new ApiError(409, "This job isn't waiting for approval.");
        await guarded({ approvalStatus: "Not submitted", approvalDecidedAt: null });
        await event("Withdrawn", input.note, job.approver?.name ?? "");
        await audit(tx, user, "Withdrew job approval request", job.title, { ip });
        if (job.approver && job.approver.id !== user.id) mails.push({ to: job.approver.email, name: job.approver.name, event: "withdrawn", link: approvalsLink });
        break;
      }
      case "approve":
      case "request_changes":
      case "reject": {
        if (job.approvalStatus !== "Pending") throw new ApiError(409, job.approvalStatus === "Approved" ? "This job is already approved." : "This job isn't waiting for approval.");
        if (job.approverUserId !== user.id) throw new ApiError(403, `Only the assigned approver${job.approver ? ` (${job.approver.name})` : ""} can review this job.`);
        if (user.id === job.createdById || user.id === job.approvalRequestedById) throw new ApiError(403, "You can't approve your own job posting.");
        if (!(await assertEligible(tx, user.id, job.department))) throw new ApiError(403, `You no longer have permission to approve ${job.department} jobs. Ask HR to assign another approver.`);
        const now = new Date();
        const status = input.action === "approve" ? "Approved" : input.action === "reject" ? "Rejected" : "Changes requested";
        await guarded({ approvalStatus: status, approvalDecidedAt: now, approvalNote: input.note, ...(input.action === "approve" && { status: "Active" }) });
        await event(status, input.note, user.name);
        await audit(tx, user, input.action === "approve" ? "Approved job" : input.action === "reject" ? "Rejected job" : "Requested job changes", `${job.title}${input.note ? ` — ${input.note.slice(0, 120)}` : ""}`, { ip });
        const ev = input.action === "approve" ? "approved" : input.action === "reject" ? "rejected" : "changes_requested";
        for (const r of requesters()) mails.push({ to: r.email, name: r.name, event: ev, link: jobLink });
        break;
      }
      case "override": {
        if (user.role !== "admin") throw new ApiError(403, "Only an admin can approve a job without its approver.");
        if (job.approvalStatus === "Approved") throw new ApiError(409, "This job is already approved.");
        if (user.id === job.createdById || user.id === job.approvalRequestedById) throw new ApiError(403, "You can't approve your own job posting. Ask the assigned approver or another admin.");
        if (!["Draft", "Closed"].includes(job.status)) throw new ApiError(409, `An ${job.status.toLowerCase()} job can't be approved.`);
        await guarded({ approvalStatus: "Approved", approvalDecidedAt: new Date(), approvalNote: input.note, status: "Active" });
        await event("Admin override", input.note, job.approver?.name ?? "");
        await audit(tx, user, "Approved job (admin override)", `${job.title} — ${input.note.slice(0, 160)}`, { ip });
        for (const r of requesters()) mails.push({ to: r.email, name: r.name, event: "override", link: jobLink });
        if (job.approvalStatus === "Pending" && job.approver && job.approver.id !== user.id) mails.push({ to: job.approver.email, name: job.approver.name, event: "withdrawn", link: approvalsLink });
        break;
      }
    }
  });

  const fresh = await prisma.job.findUniqueOrThrow({ where: { id: jobId }, include: jobInclude });
  const note = "note" in input && input.action !== "submit" && input.action !== "withdraw" ? input.note : undefined;
  const sent: { to: string; outcome: MailOutcome }[] = [];
  for (const m of mails) {
    const mail = jobApprovalEmail({ recipientName: m.name, jobTitle: fresh.title, department: fresh.department, actorName: user.name, event: m.event, note, link: m.link });
    sent.push({ to: m.to, outcome: await deliverEmail({ to: m.to, subject: mail.subject, text: mail.text, html: mail.html, kind: `job_approval_${m.event}` }) });
  }
  return { job: toJob(fresh), emails: sent.map((s) => ({ to: s.to, sent: s.outcome.sent })) };
}

/** Record that an edit reset an approved job's approval (called by updateJob inside its transaction). */
export async function recordApprovalReset(tx: Prisma.TransactionClient, user: SessionUser, jobId: string, fields: string[]) {
  await tx.jobApprovalEvent.create({ data: { jobId, action: "Approval reset by edit", actorId: user.id, actor: user.name, note: `Changed: ${fields.join(", ")}` } });
}
