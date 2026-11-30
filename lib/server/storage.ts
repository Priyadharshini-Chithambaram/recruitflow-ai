import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  GetObjectTaggingCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  PutObjectTaggingCommand,
  S3Client,
  S3ServiceException,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ApiError } from "./errors";
import { log } from "./logger";

/*
 * Private resume storage on Neon Object Storage (S3-compatible API, per-branch endpoint,
 * path-style addressing, SigV4). Variables (all Neon values; Neon runs on AWS infrastructure and speaks
 * the S3 protocol, which is why `neon env pull` writes them as AWS_*. Those names are still accepted
 * as a fallback, so a fresh pull keeps working):
 *
 *   NEON_STORAGE_ENDPOINT          (or AWS_ENDPOINT_URL_S3)    https://br-….storage.c-N.<region>.aws.neon.tech
 *   NEON_STORAGE_ACCESS_KEY_ID     (or AWS_ACCESS_KEY_ID)      Neon storage token id (nak_live_…), storage:read + storage:write
 *   NEON_STORAGE_SECRET_ACCESS_KEY (or AWS_SECRET_ACCESS_KEY)  its secret (nsk_live_…)
 *   NEON_STORAGE_REGION            (or AWS_REGION)             region code of the Neon project, e.g. ap-southeast-1 (Singapore)
 *   NEON_STORAGE_BUCKET     the private bucket for resumes
 *   RESUME_KEY_PREFIX       optional key prefix that isolates an environment, e.g. "e2e/" for tests
 *   RESUME_URL_TTL_SECONDS  download-link lifetime, default 300, clamped to 60–900
 *
 * Security model:
 *  - The bucket must not be publicly readable. The first upload in each server process checks that an
 *    unsigned GET of the new object is refused; if it isn't, the object is removed and uploads fail (503).
 *  - Keys contain no personal data: <prefix>resumes/<32 hex>.<ext>, where the hex is an HMAC (server
 *    secret) of the uploader and the file's SHA-256. Unguessable without AUTH_SECRET, and the same
 *    file uploaded again by the same user maps to the same object, so retries never create copies.
 *  - New objects are tagged state=pending; linking to a candidate sets state=linked. Neon stores
 *    lifecycle rules but does not enforce them, so cleanupAbandonedResumes() removes old pending objects
 *    that no candidate references.
 *  - Downloads are presigned GET URLs (5 min by default), issued only after an authorization check.
 */

const env = (k: string) => process.env[k]?.trim() || "";
const bucket = () => env("NEON_STORAGE_BUCKET");
const endpoint = () => env("NEON_STORAGE_ENDPOINT") || env("AWS_ENDPOINT_URL_S3");
const region = () => env("NEON_STORAGE_REGION") || env("AWS_REGION");
const accessKeyId = () => env("NEON_STORAGE_ACCESS_KEY_ID") || env("AWS_ACCESS_KEY_ID");
const secretAccessKey = () => env("NEON_STORAGE_SECRET_ACCESS_KEY") || env("AWS_SECRET_ACCESS_KEY");

/** "" or "segment/" (lowercase letters, digits, dashes). Anything else is ignored. */
export function keyPrefix(): string {
  const p = env("RESUME_KEY_PREFIX");
  return /^[a-z0-9-]+\/$/.test(p) ? p : "";
}

export function storageConfigured(): boolean {
  return Boolean(bucket() && endpoint() && accessKeyId() && secretAccessKey());
}

let client: S3Client | null = null;
let clientSig = "";
function s3(): S3Client {
  const sig = [endpoint(), region(), accessKeyId()].join("|");
  if (client && sig === clientSig) return client;
  clientSig = sig;
  client = new S3Client({
    region: region() || "ap-southeast-1",
    endpoint: endpoint(),
    forcePathStyle: true, // Neon supports path-style addressing only
    requestChecksumCalculation: "WHEN_REQUIRED", // as recommended by Neon's quickstart
    credentials: { accessKeyId: accessKeyId(), secretAccessKey: secretAccessKey() },
    maxAttempts: 3, // retries 5xx / SlowDown / network errors with backoff
  });
  return client;
}

export const urlTtlSeconds = () => Math.min(900, Math.max(60, Number(env("RESUME_URL_TTL_SECONDS")) || 300));

function requireStorage() {
  if (!storageConfigured()) {
    throw new ApiError(503, "Resume storage isn't configured: set NEON_STORAGE_BUCKET, NEON_STORAGE_ENDPOINT, NEON_STORAGE_ACCESS_KEY_ID and NEON_STORAGE_SECRET_ACCESS_KEY on the server.");
  }
}

const isNotFound = (e: unknown) => e instanceof S3ServiceException && (e.name === "NotFound" || e.name === "NoSuchKey" || e.$metadata.httpStatusCode === 404);

/** Map a storage failure to an honest API error; details go to the server log only. */
function storageError(op: string, e: unknown): never {
  if (e instanceof ApiError) throw e;
  const name = e instanceof Error ? e.name : "Unknown";
  const status = e instanceof S3ServiceException ? e.$metadata.httpStatusCode : undefined;
  const code = (e as { code?: string })?.code;
  log.error("storage_error", { op, name, status, code });
  if (isNotFound(e)) throw new ApiError(404, "The stored resume file was not found.");
  if (["InvalidAccessKeyId", "SignatureDoesNotMatch", "AccessDenied", "NoSuchBucket", "InvalidBucketName"].includes(name) || status === 403) {
    throw new ApiError(503, "Resume storage rejected the request. Check NEON_STORAGE_BUCKET and the Neon storage credentials (storage:read + storage:write).");
  }
  throw new ApiError(502, "Resume storage is unavailable right now. Try again shortly.");
}

export const RESUME_TYPES = {
  pdf: { ext: "pdf", contentType: "application/pdf" },
  docx: { ext: "docx", contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
} as const;
export type StoredKind = keyof typeof RESUME_TYPES;

function secret(): string {
  const s = env("AUTH_SECRET") || env("NEXTAUTH_SECRET");
  if (!s) throw new ApiError(503, "AUTH_SECRET is not configured.");
  return s;
}

/** Opaque, deterministic per (uploader, file content): <prefix>resumes/<32 hex>.<ext>. */
export function resumeKey(userId: string, buf: Buffer, kind: StoredKind): string {
  const sha = createHash("sha256").update(buf).digest("hex");
  const id = createHmac("sha256", secret()).update(`resume-key:${userId}:${sha}`).digest("hex").slice(0, 32);
  return `${keyPrefix()}resumes/${id}.${RESUME_TYPES[kind].ext}`;
}

const keyPattern = () => new RegExp(`^${keyPrefix().replace(/[-/]/g, (m) => `\\${m}`)}resumes\\/[0-9a-f]{32}\\.(pdf|docx)$`);

let privacyVerified = false;
/** Fail closed if the bucket serves objects without a signature. Runs once per process. */
async function assertNotPublic(key: string, justCreated: boolean) {
  if (privacyVerified) return;
  const url = `${endpoint().replace(/\/+$/, "")}/${encodeURIComponent(bucket())}/${key.split("/").map(encodeURIComponent).join("/")}`;
  let status = 0;
  try {
    status = (await fetch(url, { method: "GET", cache: "no-store", signal: AbortSignal.timeout(10_000) })).status;
  } catch {
    return; // couldn't check (network); try again on the next upload
  }
  if (status >= 200 && status < 300) {
    log.error("storage_bucket_public", { bucket: bucket() });
    if (justCreated) await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key })).catch(() => undefined);
    throw new ApiError(503, "Resume storage is misconfigured: the bucket is publicly readable. Block public access on the bucket before uploading resumes.");
  }
  privacyVerified = true;
}

/**
 * Store a resume privately. Idempotent: if this user already uploaded the same file, the existing
 * object is reused (no second upload) and its age is refreshed if it is still pending.
 */
export async function putResume(buf: Buffer, kind: StoredKind, userId: string): Promise<{ key: string; reused: boolean }> {
  requireStorage();
  const key = resumeKey(userId, buf, kind);
  let existing: { pending: boolean; ageMs: number } | null = null;
  try {
    const head = await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
    const tags = await s3().send(new GetObjectTaggingCommand({ Bucket: bucket(), Key: key }));
    existing = { pending: !tags.TagSet?.some((t) => t.Key === "state" && t.Value === "linked"), ageMs: Date.now() - (head.LastModified?.getTime() ?? 0) };
  } catch (e) {
    if (!isNotFound(e)) storageError("head", e);
  }
  // Reuse unless it's a pending object old enough that the abandoned-upload sweep could remove it soon.
  if (existing && !(existing.pending && existing.ageMs > 6 * 3600_000)) {
    await assertNotPublic(key, false);
    log.info("resume_upload_reused", { kind });
    return { key, reused: true };
  }
  try {
    await s3().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: key,
        Body: buf,
        ContentType: RESUME_TYPES[kind].contentType,
        ContentLength: buf.length,
        CacheControl: "private, no-store",
        Tagging: existing && !existing.pending ? "state=linked" : "state=pending",
        Metadata: { kind },
      }),
    );
  } catch (e) {
    storageError("put", e);
  }
  await assertNotPublic(key, !existing);
  log.info("resume_stored", { kind, bytes: buf.length });
  return { key, reused: false };
}

/** Mark an upload as referenced by a candidate so the abandoned-upload sweep leaves it alone. */
export async function markResumeLinked(key: string): Promise<void> {
  try {
    await s3().send(new PutObjectTaggingCommand({ Bucket: bucket(), Key: key, Tagging: { TagSet: [{ Key: "state", Value: "linked" }] } }));
  } catch (e) {
    storageError("tag", e);
  }
}

export async function resumeExists(key: string): Promise<boolean> {
  try {
    await s3().send(new HeadObjectCommand({ Bucket: bucket(), Key: key }));
    return true;
  } catch (e) {
    if (isNotFound(e)) return false;
    storageError("head", e);
  }
}

/** Best effort: a failure is logged (the sweep or a retry can remove it later) and never blocks the caller. */
export async function deleteResume(key: string): Promise<boolean> {
  if (!storageConfigured() || !keyPattern().test(key)) return false;
  try {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    return true;
  } catch (e) {
    log.error("storage_delete_failed", { name: e instanceof Error ? e.name : "Unknown" });
    return false;
  }
}

/** RFC 6266 header with an ASCII fallback and a UTF-8 filename*. "inline" lets the browser display it (PDF viewer). */
export function contentDisposition(fileName: string, disposition: "attachment" | "inline" = "attachment"): string {
  const clean = fileName.replace(/[\r\n"\\/]/g, "_").slice(0, 200) || "resume";
  const ascii = clean.replace(/[^\x20-\x7e]/g, "_");
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(clean)}`;
}

/** The stored file's bytes (server-side use only, e.g. converting a DOCX for preview). */
export async function getResumeBytes(key: string): Promise<Buffer> {
  requireStorage();
  try {
    const out = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
    return Buffer.from(await out.Body!.transformToByteArray());
  } catch (e) {
    storageError("get", e);
  }
}

/* ------------------------------ candidate photos ------------------------------ */
/*
 * The photo a candidate captures in the assessment portal. Same private bucket, its own prefix:
 * <prefix>photos/<32 hex>.jpg, where the hex is an HMAC of the candidate id and the image hash, so the
 * key reveals nothing and can't be guessed. Shown to staff only through short-lived signed URLs.
 */
const photoPattern = () => new RegExp(`^${keyPrefix().replace(/[-/]/g, (m) => `\\${m}`)}photos\\/[0-9a-f]{32}\\.jpg$`);

export async function putPhoto(buf: Buffer, candidateId: string): Promise<string> {
  requireStorage();
  const sha = createHash("sha256").update(buf).digest("hex");
  const key = `${keyPrefix()}photos/${createHmac("sha256", secret()).update(`photo-key:${candidateId}:${sha}`).digest("hex").slice(0, 32)}.jpg`;
  try {
    await s3().send(new PutObjectCommand({ Bucket: bucket(), Key: key, Body: buf, ContentType: "image/jpeg", ContentLength: buf.length, CacheControl: "private, no-store" }));
  } catch (e) {
    storageError("put-photo", e);
  }
  await assertNotPublic(key, true);
  return key;
}

export async function signedPhotoUrl(key: string): Promise<{ url: string; expiresIn: number }> {
  requireStorage();
  if (!photoPattern().test(key)) throw new ApiError(404, "Photo not found.");
  const expiresIn = urlTtlSeconds();
  try {
    const url = await getSignedUrl(s3(), new GetObjectCommand({ Bucket: bucket(), Key: key, ResponseContentType: "image/jpeg", ResponseCacheControl: "private, no-store" }), { expiresIn });
    return { url, expiresIn };
  } catch (e) {
    storageError("sign-photo", e);
  }
}

/** Best effort, like deleteResume. */
export async function deletePhoto(key: string): Promise<boolean> {
  if (!storageConfigured() || !photoPattern().test(key)) return false;
  try {
    await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    return true;
  } catch (e) {
    log.error("storage_delete_failed", { name: e instanceof Error ? e.name : "Unknown", what: "photo" });
    return false;
  }
}

/** Short-lived presigned GET URL. Callers must authorize the user first. */
export async function signedResumeUrl(key: string, fileName: string, disposition: "attachment" | "inline" = "attachment"): Promise<{ url: string; expiresAt: string; expiresIn: number }> {
  requireStorage();
  const expiresIn = urlTtlSeconds();
  const type = key.endsWith(".docx") ? RESUME_TYPES.docx.contentType : RESUME_TYPES.pdf.contentType;
  try {
    const url = await getSignedUrl(
      s3(),
      new GetObjectCommand({ Bucket: bucket(), Key: key, ResponseContentDisposition: contentDisposition(fileName, disposition), ResponseContentType: type, ResponseCacheControl: "private, no-store" }),
      { expiresIn },
    );
    return { url, expiresIn, expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString() };
  } catch (e) {
    storageError("sign", e);
  }
}

/**
 * Remove abandoned uploads: objects under <prefix>resumes/ older than `olderThanMs`, still tagged
 * state=pending, and referenced by no candidate (`isReferenced` checks the database). Linked or
 * untagged objects are never deleted.
 */
export async function sweepAbandonedResumes(
  isReferenced: (keys: string[]) => Promise<Set<string>>,
  opts: { olderThanMs?: number; dryRun?: boolean; maxObjects?: number } = {},
): Promise<{ scanned: number; deleted: string[]; kept: number }> {
  requireStorage();
  const cutoff = Date.now() - (opts.olderThanMs ?? 24 * 3600_000);
  const pattern = keyPattern();
  const deleted: string[] = [];
  let scanned = 0;
  let kept = 0;
  let token: string | undefined;
  try {
    do {
      const page = await s3().send(new ListObjectsV2Command({ Bucket: bucket(), Prefix: `${keyPrefix()}resumes/`, ContinuationToken: token, MaxKeys: 500 }));
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
      const old = (page.Contents ?? []).filter((o) => o.Key && pattern.test(o.Key) && (o.LastModified?.getTime() ?? Infinity) < cutoff).map((o) => o.Key!);
      scanned += page.Contents?.length ?? 0;
      const referenced = old.length ? await isReferenced(old) : new Set<string>();
      for (const key of old) {
        if (referenced.has(key)) {
          kept++;
          continue;
        }
        const tags = await s3().send(new GetObjectTaggingCommand({ Bucket: bucket(), Key: key }));
        if (!tags.TagSet?.some((t) => t.Key === "state" && t.Value === "pending")) {
          kept++;
          continue;
        }
        if (!opts.dryRun) await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
        deleted.push(key);
      }
    } while (token && scanned < (opts.maxObjects ?? 10_000));
  } catch (e) {
    storageError("sweep", e);
  }
  log.info("resume_sweep", { scanned, deleted: deleted.length, kept, dryRun: Boolean(opts.dryRun) });
  return { scanned, deleted, kept };
}

/* ------------------------------ upload receipts ------------------------------ */
/*
 * After an upload the server returns a signed receipt (HMAC with AUTH_SECRET). Creating a candidate
 * (or replacing a resume) with that receipt links the object. The receipt is bound to the uploading
 * user and expires, so a client can't attach an arbitrary object key or someone else's upload.
 */
export type UploadReceipt = { key: string; userId: string; name: string; size: number; kind: StoredKind; uploadedAt: string; exp: number };

const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;
const mac = (payload: string) => createHmac("sha256", secret()).update(`resume-receipt:${payload}`).digest("base64url");

export function signReceipt(r: Omit<UploadReceipt, "exp">): string {
  const payload = Buffer.from(JSON.stringify({ ...r, exp: Date.now() + RECEIPT_TTL_MS })).toString("base64url");
  return `${payload}.${mac(payload)}`;
}

export function verifyReceipt(token: string, userId: string): UploadReceipt {
  const [payload, sig] = token.split(".");
  const bad = () => new ApiError(400, "The resume upload reference is invalid or has expired. Upload the file again.");
  if (!payload || !sig) throw bad();
  const expected = Buffer.from(mac(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw bad();
  let r: UploadReceipt;
  try {
    r = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as UploadReceipt;
  } catch {
    throw bad();
  }
  if (typeof r.exp !== "number" || r.exp < Date.now()) throw bad();
  if (r.userId !== userId) throw new ApiError(403, "This resume upload belongs to another user.");
  if (!keyPattern().test(r.key)) throw bad();
  return r;
}
