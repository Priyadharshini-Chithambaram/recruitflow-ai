import "server-only";
import type { Prisma } from "@prisma/client";
import { prisma, transaction } from "../db";
import { dbSchema } from "../db-schema";
import { audit } from "../audit";
import { ApiError } from "../errors";
import { log } from "../logger";
import { rateLimit } from "../rate-limit";
import type { SessionUser } from "../session";
import mammoth from "mammoth";
import { deleteResume, getResumeBytes, keyPrefix, markResumeLinked, putResume, signReceipt, signedPhotoUrl, signedResumeUrl, storageConfigured, sweepAbandonedResumes } from "../storage";
import { MAX_RESUME_BYTES, detectResumeKind } from "./resume-extract";
import { interviewerScope, stamp } from "./candidates";

async function readResume(file: File) {
  if (file.size === 0) throw new ApiError(400, "The file is empty.");
  if (file.size > MAX_RESUME_BYTES) throw new ApiError(413, "File exceeds the 5 MB limit.");
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = detectResumeKind(buf, file.name); // 415 unless the content really is PDF/DOCX
  const name = file.name.replace(/[\r\n]/g, " ").slice(0, 255) || `resume.${kind}`;
  return { buf, kind, name };
}

/** Store an uploaded resume privately and return a receipt the candidate-create call can attach. HR only. */
export async function storeUploadedResume(user: SessionUser, file: File) {
  const { buf, kind, name } = await readResume(file);
  const { key, reused } = await putResume(buf, kind, user.id);
  scheduleSweep();
  const uploadedAt = new Date();
  return {
    receipt: signReceipt({ key, userId: user.id, name, size: buf.length, kind, uploadedAt: uploadedAt.toISOString() }),
    name,
    size: buf.length,
    kind,
    uploadedAt: stamp(uploadedAt),
    reused,
  };
}

type ResumeJson = Record<string, unknown> & { fileName?: string; uploadedAt?: string };

/**
 * Attach a new original file to an existing candidate (or replace the current one). The old object
 * is deleted after the database commit unless another candidate still references it. HR only.
 */
export async function replaceCandidateResume(user: SessionUser, candidateId: string, file: File, ip?: string | null) {
  const cur = await prisma.candidate.findUnique({ where: { id: candidateId }, select: { id: true, name: true, resumeFileKey: true, resume: true } });
  if (!cur) throw new ApiError(404, "Candidate not found");
  const { buf, kind, name } = await readResume(file);
  const { key } = await putResume(buf, kind, user.id);
  if (key === cur.resumeFileKey) return { fileStored: true, fileName: (cur.resume as ResumeJson)?.fileName ?? name, unchanged: true };
  const other = await prisma.candidate.findFirst({ where: { resumeFileKey: key, id: { not: candidateId } }, select: { id: true } });
  if (other) throw new ApiError(409, `This file is already attached to another candidate (${other.id}).`);
  const uploadedAt = stamp(new Date());
  await transaction(async (tx) => {
    const res = await tx.candidate.updateMany({
      where: { id: candidateId, resumeFileKey: cur.resumeFileKey }, // optimistic: nobody replaced it meanwhile
      data: { resumeFileKey: key, resume: { ...((cur.resume as ResumeJson) ?? {}), fileName: name, uploadedAt } as Prisma.InputJsonValue },
    });
    if (res.count === 0) throw new ApiError(409, "The resume was changed in the meantime — reload and try again.");
    await audit(tx, user, cur.resumeFileKey ? "Replaced resume file" : "Attached resume file", `${cur.name} (${candidateId}) · ${name}`, { candidateId, ip });
  });
  await markResumeLinked(key).catch(() => log.error("resume_link_tag_failed", { candidateId }));
  const oldDeleted = cur.resumeFileKey ? await deleteIfUnreferenced(cur.resumeFileKey) : false;
  return { fileStored: true, fileName: name, uploadedAt, oldFileDeleted: oldDeleted };
}

/** Remove the stored original file from a candidate (extracted details stay). HR only. */
export async function removeCandidateResume(user: SessionUser, candidateId: string, ip?: string | null) {
  const cur = await prisma.candidate.findUnique({ where: { id: candidateId }, select: { id: true, name: true, resumeFileKey: true, resume: true } });
  if (!cur) throw new ApiError(404, "Candidate not found");
  if (!cur.resumeFileKey) throw new ApiError(404, "No original resume file is stored for this candidate.");
  const { fileName: _f, uploadedAt: _u, ...rest } = (cur.resume as ResumeJson) ?? {};
  await transaction(async (tx) => {
    await tx.candidate.update({ where: { id: candidateId }, data: { resumeFileKey: null, resume: rest as Prisma.InputJsonValue } });
    await audit(tx, user, "Removed resume file", `${cur.name} (${candidateId})`, { candidateId, ip });
  });
  return { fileStored: false, fileDeleted: await deleteIfUnreferenced(cur.resumeFileKey) };
}

export async function deleteIfUnreferenced(key: string): Promise<boolean> {
  const still = await prisma.candidate.count({ where: { resumeFileKey: key } });
  return still ? false : deleteResume(key);
}

/**
 * Short-lived download link for a candidate's original resume. HR: any candidate. Interviewer: only
 * candidates in their scope (same rule as viewing the profile). Every issued link is audited.
 */
export async function resumeDownload(user: SessionUser, candidateId: string, ip?: string | null) {
  const rl = await rateLimit(`resume-download:${user.id}`, 60, 600);
  if (!rl.ok) throw new ApiError(429, "Too many downloads. Try again in a few minutes.");
  const { c, key, fileName } = await storedResume(user, candidateId);
  const link = await signedResumeUrl(key, fileName);
  await audit(prisma, user, "Downloaded resume", `${c.name} (${c.id})`, { candidateId: c.id, ip });
  return { ...link, fileName };
}

/** Same access rule as downloading: HR any candidate, interviewers only candidates in their scope. */
async function storedResume(user: SessionUser, candidateId: string) {
  const isHr = user.role !== "interviewer";
  const c = await prisma.candidate.findFirst({
    where: { id: candidateId, ...(isHr ? {} : interviewerScope(user.interviewerId ?? "__none__", user.id)) },
    select: { id: true, name: true, resumeFileKey: true, resume: true },
  });
  if (!c) throw new ApiError(404, "Candidate not found");
  if (!c.resumeFileKey) throw new ApiError(404, "No original resume file is stored for this candidate.");
  const fileName = (c.resume as ResumeJson | null)?.fileName || `${c.id}-resume.${c.resumeFileKey.split(".").pop()}`;
  return { c, key: c.resumeFileKey, fileName };
}

/** Short-lived link to the photo the candidate captured in the portal (same access rule as the resume). */
export async function candidatePhoto(user: SessionUser, candidateId: string) {
  const isHr = user.role !== "interviewer";
  const c = await prisma.candidate.findFirst({
    where: { id: candidateId, ...(isHr ? {} : interviewerScope(user.interviewerId ?? "__none__", user.id)) },
    select: { photoKey: true },
  });
  if (!c) throw new ApiError(404, "Candidate not found");
  if (!c.photoKey) throw new ApiError(404, "No photo has been captured for this candidate.");
  return signedPhotoUrl(c.photoKey);
}

/**
 * In-app preview of the original file. PDF: a short-lived link served inline (the browser's PDF viewer
 * shows it). DOCX: browsers can't display Word files, so it is converted to HTML here; the client shows
 * that HTML in a sandboxed iframe (no scripts), so content from the file can't run in the app.
 */
export async function resumePreview(user: SessionUser, candidateId: string, ip?: string | null) {
  const rl = await rateLimit(`resume-download:${user.id}`, 60, 600);
  if (!rl.ok) throw new ApiError(429, "Too many requests. Try again in a few minutes.");
  const { c, key, fileName } = await storedResume(user, candidateId);
  await audit(prisma, user, "Viewed resume", `${c.name} (${c.id})`, { candidateId: c.id, ip });
  if (key.endsWith(".pdf")) return { kind: "pdf" as const, fileName, ...(await signedResumeUrl(key, fileName, "inline")) };
  const { value } = await mammoth.convertToHtml({ buffer: await getResumeBytes(key) }).catch(() => {
    throw new ApiError(422, "This Word file couldn't be converted for preview. Download it instead.");
  });
  return { kind: "docx" as const, fileName, html: value };
}

/* ------------------------------ abandoned uploads ------------------------------ */
/**
 * Delete uploads that were never attached to a candidate (older than 24 h, still "pending").
 * Refuses to run when the database is a non-public schema but no key prefix isolates its objects,
 * so a test database can never judge (and delete) another environment's files.
 */
export async function cleanupAbandonedResumes(opts: { olderThanMs?: number; dryRun?: boolean } = {}) {
  if (!storageConfigured()) return { scanned: 0, deleted: [] as string[], kept: 0, skipped: "storage not configured" };
  if (dbSchema() !== "public" && !keyPrefix()) throw new Error(`Refusing to sweep: database schema "${dbSchema()}" needs a RESUME_KEY_PREFIX`);
  return sweepAbandonedResumes(async (keys) => {
    const rows = await prisma.candidate.findMany({ where: { resumeFileKey: { in: keys } }, select: { resumeFileKey: true } });
    return new Set(rows.map((r) => r.resumeFileKey!));
  }, opts);
}

/** At most once an hour per environment, sweep in the background after an upload. */
function scheduleSweep() {
  void rateLimit(`storage-sweep:${keyPrefix() || "root"}`, 1, 3600)
    .then((r) => (r.ok ? cleanupAbandonedResumes() : null))
    .catch((e) => log.error("resume_sweep_failed", { name: e instanceof Error ? e.name : "Unknown" }));
}
