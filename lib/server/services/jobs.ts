import "server-only";
import type { Job as JobRow, Prisma } from "@prisma/client";
import type { Job, StageCfg } from "@/lib/mock/types";
import { APPROVAL_FIELDS, jobPatchSchema, type JobInputDTO } from "@/lib/validation/job";
import { countsError } from "@/lib/departments";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import type { SessionUser } from "../session";
import { DEFAULT_TZ, utcToZoned } from "../time";
import { stamp } from "./candidates";
import { recordApprovalReset } from "./job-approvals";

/** Approver and requester names for the job DTO. */
export const jobInclude = { approver: { select: { name: true } }, approvalRequestedBy: { select: { name: true } } } satisfies Prisma.JobInclude;
type JobWithPeople = JobRow & { approver?: { name: string } | null; approvalRequestedBy?: { name: string } | null };

/** DB row → the Job shape the UI already renders. */
export function toJob(r: JobWithPeople): Job {
  return {
    id: r.id,
    title: r.title,
    department: r.department,
    location: r.location,
    experience: `${r.minExp}–${r.maxExp} yrs`,
    minExp: r.minExp,
    maxExp: r.maxExp,
    vacancies: r.vacancies,
    status: r.status as Job["status"],
    createdAt: utcToZoned(r.createdAt, DEFAULT_TZ).date,
    type: r.type,
    salary: r.salary,
    summary: r.summary,
    responsibilities: r.responsibilities,
    education: r.education,
    skills: r.skills,
    optionalSkills: r.optionalSkills,
    assessmentCategories: r.assessmentCategories as Job["assessmentCategories"],
    assessmentCounts: (r.assessmentCounts ?? {}) as Job["assessmentCounts"],
    workflow: r.workflow as unknown as StageCfg[],
    approvalStatus: r.approvalStatus as Job["approvalStatus"],
    approverUserId: r.approverUserId,
    approverName: r.approver?.name ?? null,
    approvalRequestedBy: r.approvalRequestedBy?.name ?? null,
    approvalRequestedAt: r.approvalRequestedAt ? stamp(r.approvalRequestedAt) : null,
    approvalDecidedAt: r.approvalDecidedAt ? stamp(r.approvalDecidedAt) : null,
    approvalNote: r.approvalNote,
    createdById: r.createdById,
  };
}

const NEEDS_APPROVAL = "This job needs approval before it can go live. Submit it for approval; it becomes active once the approver approves it.";

const toData = (i: Partial<JobInputDTO>) => ({
  ...i,
  workflow: i.workflow as unknown as Prisma.InputJsonValue | undefined,
  assessmentCounts: i.assessmentCounts as Prisma.InputJsonValue | undefined,
});

export async function listJobs() {
  const rows = await prisma.job.findMany({ include: jobInclude, orderBy: { createdAt: "desc" } });
  return rows.map(toJob);
}

export async function getJob(id: string) {
  const r = await prisma.job.findUnique({ where: { id }, include: jobInclude });
  if (!r) throw new ApiError(404, "Job not found");
  return toJob(r);
}

export async function createJob(user: SessionUser, input: JobInputDTO, ip?: string | null) {
  // New jobs start as drafts; they go live through the approval workflow.
  if (input.status !== "Draft") throw new ApiError(409, NEEDS_APPROVAL);
  return transaction(async (tx) => {
    const r = await tx.job.create({ data: { ...toData(input), createdById: user.id } as Prisma.JobUncheckedCreateInput, include: jobInclude });
    await audit(tx, user, "Created job", `${r.title} (${r.status})`, { ip });
    return toJob(r);
  });
}

export async function updateJob(user: SessionUser, id: string, patch: Partial<JobInputDTO>, ip?: string | null) {
  return transaction(async (tx) => {
    const cur = await tx.job.findUnique({ where: { id } });
    if (!cur) throw new ApiError(404, "Job not found");
    const merged = { minExp: patch.minExp ?? cur.minExp, maxExp: patch.maxExp ?? cur.maxExp };
    if (merged.maxExp < merged.minExp) throw new ApiError(400, "Max must be ≥ min experience");
    if (patch.assessmentCounts && Object.keys(patch.assessmentCounts).length) {
      const msg = countsError(patch.assessmentCounts, patch.department ?? cur.department);
      if (msg) throw new ApiError(400, msg);
    }
    if (cur.approvalStatus === "Pending") throw new ApiError(409, "This job is waiting for approval. Withdraw the approval request before editing it.");
    const { status, ...fields } = jobPatchSchema.parse(patch);
    if (status !== undefined && status !== cur.status) throw new ApiError(400, "Change the job status with Activate / Deactivate, not in the edit form.");
    // Changing what the approver signed off on needs a new approval; a live job goes back to draft.
    const changed = cur.approvalStatus === "Approved" ? APPROVAL_FIELDS.filter((k) => k in fields && JSON.stringify(fields[k]) !== JSON.stringify(cur[k])) : [];
    const reset = changed.length > 0;
    const r = await tx.job.update({
      where: { id },
      data: { ...toData(fields), ...(reset && { approvalStatus: "Not submitted", approvalDecidedAt: null, approvalNote: "", ...(cur.status === "Active" && { status: "Draft" }) }) },
      include: jobInclude,
    });
    if (reset) await recordApprovalReset(tx, user, id, changed);
    await audit(tx, user, "Updated job", `${r.title}${reset ? ` — approval reset (${changed.join(", ")})` : ""}`, { ip });
    return toJob(r);
  });
}

export async function setJobStatus(user: SessionUser, id: string, status: Job["status"], ip?: string | null) {
  return transaction(async (tx) => {
    const cur = await tx.job.findUnique({ where: { id }, select: { status: true, approvalStatus: true } });
    if (!cur) throw new ApiError(404, "Job not found");
    if (status === "Active" && cur.approvalStatus !== "Approved") throw new ApiError(409, cur.approvalStatus === "Pending" ? "This job is still waiting for approval." : NEEDS_APPROVAL);
    if (cur.approvalStatus === "Pending" && status !== "Draft") throw new ApiError(409, "This job is waiting for approval. Withdraw the request first.");
    const r = await tx.job.update({ where: { id }, data: { status }, include: jobInclude });
    const action = { Active: "Activated job", Closed: "Deactivated job", Archived: "Archived job", Draft: "Moved job to draft" }[status] ?? "Changed job status";
    await audit(tx, user, action, `${r.title} → ${status}`, { ip });
    return toJob(r);
  });
}

export async function duplicateJob(user: SessionUser, id: string, ip?: string | null) {
  return transaction(async (tx) => {
    const j = await tx.job.findUnique({ where: { id } });
    if (!j) throw new ApiError(404, "Job not found");
    const { id: _id, createdAt: _c, updatedAt: _u, createdById: _b, approvalStatus: _s, approverUserId: _a, approvalRequestedById: _r, approvalRequestedAt: _ra, approvalDecidedAt: _d, approvalNote: _n, ...rest } = j;
    // a copy is a new posting: it needs its own approval
    const r = await tx.job.create({ data: { ...rest, workflow: j.workflow as Prisma.InputJsonValue, assessmentCounts: j.assessmentCounts as Prisma.InputJsonValue, title: `${j.title} (Copy)`, status: "Draft", createdById: user.id }, include: jobInclude });
    await audit(tx, user, "Duplicated job", `${j.title} → ${r.id}`, { ip });
    return toJob(r);
  });
}

/**
 * Deletion is only allowed for jobs without applications (keeps candidate history intact).
 * `externalApplications` lets the client report applications that still live in the not-yet-migrated
 * candidate module; it can only make the check stricter, never bypass it.
 */
export async function deleteJob(user: SessionUser, id: string, externalApplications = 0, ip?: string | null) {
  return transaction(async (tx) => {
    const j = await tx.job.findUnique({ where: { id }, select: { title: true, _count: { select: { applications: true, offers: true } } } });
    if (!j) throw new ApiError(404, "Job not found");
    const apps = j._count.applications + externalApplications;
    if (apps || j._count.offers) throw new ApiError(409, `${apps} application(s) reference this job. Close or archive it instead.`);
    await tx.job.delete({ where: { id } }); // assessments + generated questions cascade
    await audit(tx, user, "Deleted job", j.title, { ip });
    return { ok: true as const };
  });
}
