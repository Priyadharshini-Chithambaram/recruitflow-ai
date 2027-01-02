import "server-only";
import { Prisma, type Application as AppRow, type Candidate as CandRow, type CandidateNote as NoteRow, type StageEvent as EventRow } from "@prisma/client";
import type { Application, Candidate, ResumeInfo, Stage } from "@/lib/mock/types";
import {
  normalizeEmail,
  normalizeLinkedin,
  normalizePhone,
  type CandidateInputDTO,
  candidatePatchSchema,
  listQuerySchema,
} from "@/lib/validation/candidate";
import type { z } from "zod";
import { prisma, transaction } from "../db";
import { qualified } from "../db-schema";
import { audit } from "../audit";
import { ApiError } from "../errors";
import type { SessionUser } from "../session";
import { DEFAULT_TZ, utcToZoned } from "../time";
import { log } from "../logger";
import { deletePhoto, deleteResume, markResumeLinked, resumeExists, verifyReceipt } from "../storage";

type Tx = Prisma.TransactionClient;

/* --------------------------------- mapping --------------------------------- */
export const dateOnly = (d: Date) => utcToZoned(d, DEFAULT_TZ).date;
export const stamp = (d: Date) => {
  const z = utcToZoned(d, DEFAULT_TZ);
  return `${z.date} ${z.time}`;
};

type AppWithHistory = AppRow & { history: EventRow[] };
type CandWithRels = CandRow & { notes?: NoteRow[]; applications: AppWithHistory[] };

export function toApplication(a: AppWithHistory, opts: { redact?: boolean } = {}): Application {
  return {
    id: a.id,
    candidateId: a.candidateId,
    jobId: a.jobId,
    appliedAt: dateOnly(a.appliedAt),
    stage: a.stage as Stage,
    status: a.status as Application["status"],
    match: a.match,
    screening: (a.screening as unknown as Application["screening"]) ?? undefined,
    rejectionReason: a.rejectionReason ?? undefined,
    history: [...a.history].sort((x, y) => x.at.getTime() - y.at.getTime()).map((h) => ({ at: stamp(h.at), stage: h.stage as Stage, note: h.note, actor: h.actor })),
    // HR evaluation holds compensation details — HR only.
    hrEvaluation: opts.redact ? undefined : ((a.hrEvaluation as unknown as Application["hrEvaluation"]) ?? undefined),
    decision: (a.decision as unknown as Application["decision"]) ?? undefined,
    autoInvite: opts.redact ? undefined : ((a.autoInvite as unknown as Application["autoInvite"]) ?? undefined),
    inviteResends: a.inviteResends,
    assessmentResets: a.assessmentResets,
  };
}

/** The candidate's "primary" application drives the list-view mirror fields (same rule as before). */
export function primaryApplication<T extends { stage: string; appliedAt: Date | string }>(apps: T[]): T | undefined {
  const t = (x: T) => (typeof x.appliedAt === "string" ? x.appliedAt : x.appliedAt.toISOString());
  const byNewest = [...apps].sort((a, b) => t(b).localeCompare(t(a)));
  const active = byNewest.filter((a) => a.stage !== "Rejected");
  return active.find((a) => a.stage !== "Applied") ?? active[0] ?? byNewest[0];
}

export function toCandidate(c: CandWithRels, opts: { redact?: boolean } = {}): Candidate {
  const p = primaryApplication(c.applications);
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    location: c.location,
    designation: c.designation,
    experience: c.experience,
    skills: c.skills,
    source: c.source as Candidate["source"],
    addedAt: dateOnly(c.addedAt),
    verifiedByHr: c.verifiedByHr,
    // The object key never leaves the server; the client only learns whether a file is stored.
    resume: { ...(c.resume as unknown as ResumeInfo), fileStored: Boolean(c.resumeFileKey) },
    // Same for the portal photo: only whether (and when) it was captured.
    photoCapturedAt: c.photoKey && c.photoCapturedAt ? stamp(c.photoCapturedAt) : undefined,
    notes: opts.redact ? [] : (c.notes ?? []).map((n) => ({ id: n.id, text: n.text, by: n.byName, at: stamp(n.at) })),
    linkedin: c.linkedin ?? undefined,
    jobId: p?.jobId ?? "",
    stage: (p?.stage as Stage) ?? "Applied",
    status: (p?.status as Candidate["status"]) ?? "New",
    match: p?.match ?? 0,
  };
}

const withRels = { notes: { orderBy: { at: "desc" } }, applications: { include: { history: true } } } satisfies Prisma.CandidateInclude;

/* ------------------------------ access scoping ------------------------------ */
/**
 * HR sees everything. An interviewer sees only candidates they interview: an interview assigned
 * to them in the database, or an application currently in an interview stage (interviews created in
 * the not-yet-migrated scheduling module are still held in the browser). Internal notes and the HR
 * evaluation are never sent to interviewers.
 */
export function interviewerScope(interviewerId: string, userId?: string): Prisma.CandidateWhereInput {
  return {
    applications: {
      // userId: HR interviews hosted by an interviewer in the Human Resources department
      some: { OR: [{ interviews: { some: { interviewerId } } }, ...(userId ? [{ interviews: { some: { hostUserId: userId } } }] : []), { stage: { in: ["Technical", "HR Round"] } }] },
    },
  };
}

export async function workspace(user: SessionUser): Promise<{ candidates: Candidate[]; applications: Application[] }> {
  const isHr = user.role !== "interviewer";
  if (!isHr && !user.interviewerId) return { candidates: [], applications: [] };
  const rows = await prisma.candidate.findMany({
    where: isHr ? {} : interviewerScope(user.interviewerId!, user.id),
    include: withRels,
    orderBy: { addedAt: "desc" },
  });
  const redact = !isHr;
  return {
    candidates: rows.map((c) => toCandidate(c, { redact })),
    applications: rows.flatMap((c) => c.applications.map((a) => toApplication(a, { redact }))),
  };
}

export async function getCandidate(user: SessionUser, id: string) {
  const isHr = user.role !== "interviewer";
  const c = await prisma.candidate.findFirst({ where: { id, ...(isHr ? {} : interviewerScope(user.interviewerId ?? "__none__", user.id)) }, include: withRels });
  if (!c) throw new ApiError(404, "Candidate not found");
  return { candidate: toCandidate(c, { redact: !isHr }), applications: c.applications.map((a) => toApplication(a, { redact: !isHr })) };
}

/* --------------------------------- search ---------------------------------- */
const ORDER: Record<string, Prisma.Sql> = {
  match: Prisma.sql`best_match DESC, c."addedAt" DESC`,
  new: Prisma.sql`c."addedAt" DESC`,
  exp: Prisma.sql`c.experience DESC, c.name ASC`,
  az: Prisma.sql`lower(c.name) ASC`,
};

/** Server-side search + filters + sort + pagination over PostgreSQL. HR only. */
export async function searchCandidates(query: z.infer<typeof listQuerySchema>) {
  const { q, jobId, stage, source, sort, page, pageSize } = query;
  const like = `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
  const C = Prisma.raw(qualified("Candidate"));
  const A = Prisma.raw(qualified("Application"));
  const rows = await prisma.$queryRaw<{ id: string; total: bigint }[]>`
    SELECT c.id, COUNT(*) OVER() AS total,
           COALESCE((SELECT max(a.match) FROM ${A} a WHERE a."candidateId" = c.id), 0) AS best_match
    FROM ${C} c
    WHERE (${q} = '' OR c.name ILIKE ${like} OR c.email ILIKE ${like} OR c.designation ILIKE ${like}
           OR array_to_string(c.skills, ' ') ILIKE ${like})
      AND (${source} = '' OR c.source = ${source})
      AND (${jobId} = '' OR EXISTS (SELECT 1 FROM ${A} a WHERE a."candidateId" = c.id AND a."jobId" = ${jobId}))
      AND (${stage} = '' OR EXISTS (SELECT 1 FROM ${A} a WHERE a."candidateId" = c.id AND a.stage = ${stage}))
    ORDER BY ${ORDER[sort]}
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  const ids = rows.map((r) => r.id);
  const total = rows.length ? Number(rows[0].total) : 0;
  const found = ids.length ? await prisma.candidate.findMany({ where: { id: { in: ids } }, include: withRels }) : [];
  const byId = new Map(found.map((c) => [c.id, c]));
  const items = ids.map((id) => byId.get(id)!).filter(Boolean);
  const totalAll = await prisma.candidate.count();
  return {
    items: items.map((c) => ({ ...toCandidate(c), applicationCount: c.applications.length })),
    total,
    totalAll,
    page,
    pageSize,
  };
}

/* --------------------------- duplicate detection --------------------------- */
export type DuplicateMatch = {
  candidateId: string;
  name: string;
  email: string;
  phone: string;
  matchType: "exact_email" | "exact_phone" | "linkedin" | "similar_name";
  similarity: number;
  /** email matches can never be overridden; phone / LinkedIn matches can, after HR review */
  blocking: "always" | "unless_confirmed" | "never";
  existingJobTitle: string;
  existingStage: string;
  applications: { id: string; jobId: string; jobTitle: string; stage: string }[];
};

export async function findDuplicates(
  tx: Tx | typeof prisma,
  input: { email?: string; phone?: string; linkedin?: string | null; name?: string; excludeId?: string },
): Promise<DuplicateMatch[]> {
  const email = input.email ? normalizeEmail(input.email) : "";
  const phone = input.phone ? normalizePhone(input.phone) : "";
  const li = normalizeLinkedin(input.linkedin);
  const name = input.name?.trim() ?? "";
  const or: Prisma.CandidateWhereInput[] = [];
  if (email) or.push({ email });
  if (phone.length >= 8) or.push({ phoneNorm: phone });
  if (li) or.push({ linkedinNorm: li });
  if (name.length >= 3) or.push({ name: { equals: name, mode: "insensitive" } });
  if (!or.length) return [];
  const rows = await tx.candidate.findMany({
    where: { OR: or, ...(input.excludeId ? { id: { not: input.excludeId } } : {}) },
    include: { applications: { include: { job: { select: { title: true } } } } },
    take: 10,
  });
  return rows
    .map((c): DuplicateMatch => {
      const [matchType, similarity, blocking]: [DuplicateMatch["matchType"], number, DuplicateMatch["blocking"]] =
        email && c.email === email
          ? ["exact_email", 1, "always"]
          : phone.length >= 8 && c.phoneNorm === phone
            ? ["exact_phone", 0.95, "unless_confirmed"]
            : li && c.linkedinNorm === li
              ? ["linkedin", 0.95, "unless_confirmed"]
              : ["similar_name", 0.6, "never"];
      const p = primaryApplication(c.applications);
      return {
        candidateId: c.id,
        name: c.name,
        email: c.email,
        phone: c.phone,
        matchType,
        similarity,
        blocking,
        existingJobTitle: p?.job.title ?? "—",
        existingStage: p?.stage ?? "No application",
        applications: c.applications.map((a) => ({ id: a.id, jobId: a.jobId, jobTitle: a.job.title, stage: a.stage })),
      };
    })
    .sort((a, b) => b.similarity - a.similarity);
}

/* ---------------------------------- CRUD ----------------------------------- */
const candData = (i: Partial<CandidateInputDTO>) => ({
  ...(i.name !== undefined && { name: i.name }),
  ...(i.email !== undefined && { email: normalizeEmail(i.email) }),
  ...(i.phone !== undefined && { phone: i.phone, phoneNorm: normalizePhone(i.phone) }),
  ...(i.location !== undefined && { location: i.location }),
  ...(i.designation !== undefined && { designation: i.designation }),
  ...(i.experience !== undefined && { experience: i.experience }),
  ...(i.skills !== undefined && { skills: i.skills }),
  ...(i.linkedin !== undefined && { linkedin: i.linkedin || null, linkedinNorm: normalizeLinkedin(i.linkedin) }),
  ...(i.verifiedByHr !== undefined && { verifiedByHr: i.verifiedByHr }),
});

function assertNoBlockingDuplicates(dups: DuplicateMatch[], confirmed: boolean) {
  const blocking = dups.filter((d) => d.blocking === "always" || (d.blocking === "unless_confirmed" && !confirmed));
  if (blocking.length) {
    const d = blocking[0];
    const why = d.matchType === "exact_email" ? "email address" : d.matchType === "exact_phone" ? "phone number" : "LinkedIn profile";
    throw new ApiError(409, `A candidate with this ${why} already exists (${d.name}, ${d.candidateId}).`, { duplicates: blocking });
  }
}

async function assertJobOpen(tx: Tx | typeof prisma, jobId: string) {
  const job = await tx.job.findUnique({ where: { id: jobId }, select: { id: true, title: true, status: true } });
  if (!job) throw new ApiError(404, "Job not found");
  if (job.status !== "Active") throw new ApiError(409, `${job.title} is ${job.status.toLowerCase()} — only active jobs accept applications.`);
  return job;
}

const firstEvent = (user: SessionUser) => ({ stage: "Applied", note: "Application created — awaiting resume screening", actor: user.name });
const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/**
 * Creates the application at "Applied". No score and no stage change until a real evaluation happens.
 * The (candidateId, jobId) unique constraint is the duplicate-application guard; its violation is
 * reported as a readable 409. Kept to a few statements: every statement is a network round trip.
 */
export async function insertApplication(tx: Tx, user: SessionUser, candidateId: string, jobId: string, ip?: string | null) {
  const job = await assertJobOpen(tx, jobId);
  let app;
  try {
    app = await tx.application.create({
      data: { candidateId, jobId, stage: "Applied", status: "New", history: { create: firstEvent(user) } },
      include: { history: true, candidate: { select: { name: true } } },
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, `This candidate already has an application for ${job.title}.`);
    throw e;
  }
  await audit(tx, user, "Added candidate to role", `${app.candidate.name} · ${job.title}`, { candidateId, applicationId: app.id, ip });
  return app;
}

/** Re-check inside the transaction for identifiers inserted since the pre-check (one statement). */
async function raceCheck(tx: Tx, email: string, phoneNorm: string, linkedinNorm: string | null, known: Set<string>, confirmed: boolean) {
  const or: Prisma.CandidateWhereInput[] = [{ email }];
  if (!confirmed && phoneNorm.length >= 8) or.push({ phoneNorm });
  if (!confirmed && linkedinNorm) or.push({ linkedinNorm });
  const hit = await tx.candidate.findFirst({ where: { OR: or, id: { notIn: [...known] } }, select: { id: true } });
  if (hit) throw new ApiError(409, "A matching candidate was just added by someone else. Check for duplicates again.");
}

export async function createCandidate(
  user: SessionUser,
  input: CandidateInputDTO,
  jobId: string,
  confirmNotDuplicate: boolean,
  ip?: string | null,
  resumeUpload?: string,
) {
  // A resume upload receipt is verified (signature, owner, expiry) before anything else.
  const receipt = resumeUpload ? verifyReceipt(resumeUpload, user.id) : null;
  // Read-only checks run in parallel before the write transaction.
  const [dups, job, fileOk, fileTaken] = await Promise.all([
    findDuplicates(prisma, input),
    assertJobOpen(prisma, jobId),
    receipt ? resumeExists(receipt.key) : true,
    receipt ? prisma.candidate.findFirst({ where: { resumeFileKey: receipt.key }, select: { id: true } }) : null,
  ]);
  assertNoBlockingDuplicates(dups, confirmNotDuplicate);
  if (!fileOk) throw new ApiError(400, "The uploaded resume file is no longer available. Upload it again.");
  if (fileTaken) throw new ApiError(409, "This uploaded resume is already attached to another candidate.");
  const data = candData(input);
  const resume = receipt ? { ...input.resume, fileName: receipt.name, uploadedAt: stamp(new Date(receipt.uploadedAt)) } : { ...input.resume, fileName: undefined };
  let id: string;
  try {
    id = await transaction(
      async (tx) => {
        await raceCheck(tx, data.email!, data.phoneNorm!, data.linkedinNorm ?? null, new Set(dups.map((d) => d.candidateId)), confirmNotDuplicate);
        const c = await tx.candidate.create({
          data: {
            ...data,
            name: input.name,
            email: input.email,
            phone: input.phone,
            source: input.source,
            resume: resume as Prisma.InputJsonValue,
            resumeFileKey: receipt?.key ?? null,
            verifiedByHr: input.verifiedByHr ?? true,
            applications: { create: { jobId: job.id, stage: "Applied", status: "New", history: { create: firstEvent(user) } } },
          },
          select: { id: true, name: true, applications: { select: { id: true } } },
        });
        const appId = c.applications[0].id;
        await tx.auditLog.createMany({
          data: [
            { actorId: user.id, actor: user.name, action: input.resume.aiExtracted ? "Uploaded resume" : "Added candidate", target: `${c.name} · ${job.title}`, candidateId: c.id, ip: ip ?? null },
            ...(confirmNotDuplicate ? [{ actorId: user.id, actor: user.name, action: "Duplicate warning overridden", target: `${c.name}: HR confirmed a different person`, candidateId: c.id, ip: ip ?? null }] : []),
            { actorId: user.id, actor: user.name, action: "Added candidate to role", target: `${c.name} · ${job.title}`, candidateId: c.id, applicationId: appId, ip: ip ?? null },
          ],
        });
        return c.id;
      },
      { isolationLevel: "Serializable" },
    );
  } catch (e) {
    if (isUniqueViolation(e)) throw new ApiError(409, "A candidate with this email already exists.", { duplicates: await findDuplicates(prisma, { email: input.email }) });
    throw e;
  }
  if (receipt) {
    // Clears the "pending" tag so the abandoned-upload lifecycle rule won't expire it. Failure is logged, not fatal.
    await markResumeLinked(receipt.key).catch(() => log.error("resume_link_tag_failed", { candidateId: id }));
  }
  const full = await prisma.candidate.findUniqueOrThrow({ where: { id }, include: withRels });
  return { candidate: toCandidate(full), application: toApplication(full.applications[0]) };
}

export async function updateCandidate(user: SessionUser, id: string, patch: z.infer<typeof candidatePatchSchema>, ip?: string | null) {
  return transaction(async (tx) => {
    const cur = await tx.candidate.findUnique({ where: { id } });
    if (!cur) throw new ApiError(404, "Candidate not found");
    if (patch.email || patch.phone || patch.linkedin) {
      const dups = (await findDuplicates(tx, { email: patch.email, phone: patch.phone, linkedin: patch.linkedin, excludeId: id })).filter((d) => d.blocking !== "never");
      assertNoBlockingDuplicates(dups, false);
    }
    await tx.candidate.update({ where: { id }, data: candData(patch) });
    const changed = Object.keys(patch).filter((k) => JSON.stringify((patch as Record<string, unknown>)[k]) !== JSON.stringify((cur as Record<string, unknown>)[k]));
    await audit(tx, user, "Updated candidate", `${cur.name}${changed.length ? ` (${changed.join(", ")})` : ""}`, { candidateId: id, ip });
    const full = await tx.candidate.findUniqueOrThrow({ where: { id }, include: withRels });
    return toCandidate(full);
  });
}

export async function addNote(user: SessionUser, candidateId: string, text: string, ip?: string | null) {
  return transaction(async (tx) => {
    const c = await tx.candidate.findUnique({ where: { id: candidateId }, select: { name: true } });
    if (!c) throw new ApiError(404, "Candidate not found");
    const n = await tx.candidateNote.create({ data: { candidateId, text, byName: user.name, byUserId: user.id } });
    await audit(tx, user, "Added note", c.name, { candidateId, ip });
    return { id: n.id, text: n.text, by: n.byName, at: stamp(n.at) };
  });
}

/**
 * Hard delete (also serves data-erasure requests). Blocked once an offer or hire exists, because
 * those records must be retained; reject the application instead.
 */
export async function deleteCandidate(user: SessionUser, id: string, ip?: string | null) {
  const out = await transaction(async (tx) => {
    const c = await tx.candidate.findUnique({ where: { id }, include: { applications: { select: { stage: true, _count: { select: { offers: true } } } } } });
    if (!c) throw new ApiError(404, "Candidate not found");
    if (c.applications.some((a) => a.stage === "Offer" || a.stage === "Hired" || a._count.offers > 0)) {
      throw new ApiError(409, "This candidate has an offer or hire on record and can't be deleted. Reject the application instead.");
    }
    await tx.candidate.delete({ where: { id } }); // notes, applications, history, interviews… cascade
    await audit(tx, user, "Deleted candidate", `${c.name} (${c.applications.length} application(s) removed)`, { ip });
    return { ok: true as const, removedApplications: c.applications.length, fileKey: c.resumeFileKey, photoKey: c.photoKey };
  });
  // The stored files go with the candidate (after commit; a failure is logged for later cleanup).
  const resumeFileDeleted = out.fileKey ? await deleteResume(out.fileKey) : false;
  if (out.photoKey) await deletePhoto(out.photoKey);
  return { ok: out.ok, removedApplications: out.removedApplications, resumeFileDeleted };
}
