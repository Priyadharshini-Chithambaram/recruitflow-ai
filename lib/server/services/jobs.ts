import "server-only";
import type { Job as JobRow, Prisma } from "@prisma/client";
import type { Job, StageCfg } from "@/lib/mock/types";
import { jobPatchSchema, type JobInputDTO } from "@/lib/validation/job";
import { countsError } from "@/lib/departments";
import { prisma, transaction } from "../db";
import { audit } from "../audit";
import { ApiError } from "../errors";
import type { SessionUser } from "../session";
import { DEFAULT_TZ, utcToZoned } from "../time";

/** DB row → the Job shape the UI already renders. */
export function toJob(r: JobRow): Job {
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
  };
}

const toData = (i: Partial<JobInputDTO>) => ({
  ...i,
  workflow: i.workflow as unknown as Prisma.InputJsonValue | undefined,
  assessmentCounts: i.assessmentCounts as Prisma.InputJsonValue | undefined,
});

export async function listJobs() {
  const rows = await prisma.job.findMany({ orderBy: { createdAt: "desc" } });
  return rows.map(toJob);
}

export async function getJob(id: string) {
  const r = await prisma.job.findUnique({ where: { id } });
  if (!r) throw new ApiError(404, "Job not found");
  return toJob(r);
}

export async function createJob(user: SessionUser, input: JobInputDTO, ip?: string | null) {
  return transaction(async (tx) => {
    const r = await tx.job.create({ data: { ...toData(input), createdById: user.id } as Prisma.JobUncheckedCreateInput });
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
    const r = await tx.job.update({ where: { id }, data: toData(jobPatchSchema.parse(patch)) });
    await audit(tx, user, "Updated job", r.title, { ip });
    return toJob(r);
  });
}

export async function setJobStatus(user: SessionUser, id: string, status: Job["status"], ip?: string | null) {
  return transaction(async (tx) => {
    const r = await tx.job.update({ where: { id }, data: { status } });
    const action = { Active: "Activated job", Closed: "Deactivated job", Archived: "Archived job", Draft: "Moved job to draft" }[status] ?? "Changed job status";
    await audit(tx, user, action, `${r.title} → ${status}`, { ip });
    return toJob(r);
  });
}

export async function duplicateJob(user: SessionUser, id: string, ip?: string | null) {
  return transaction(async (tx) => {
    const j = await tx.job.findUnique({ where: { id } });
    if (!j) throw new ApiError(404, "Job not found");
    const { id: _id, createdAt: _c, updatedAt: _u, createdById: _b, ...rest } = j;
    const r = await tx.job.create({ data: { ...rest, workflow: j.workflow as Prisma.InputJsonValue, assessmentCounts: j.assessmentCounts as Prisma.InputJsonValue, title: `${j.title} (Copy)`, status: "Draft", createdById: user.id } });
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
