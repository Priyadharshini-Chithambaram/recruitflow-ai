import { route } from "@/lib/server/api";
import { ApiError } from "@/lib/server/errors";
import { rateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/server/session";
import { audit } from "@/lib/server/audit";
import { prisma } from "@/lib/server/db";
import { MAX_RESUME_BYTES, extractResume } from "@/lib/server/services/resume-extract";
import { precheckResume } from "@/lib/server/services/resume-precheck";

export const runtime = "nodejs";
export const maxDuration = 120;

/** POST /api/resumes/extract — multipart `file` (PDF or DOCX, ≤ 5 MB) → structured resume data (HR). Nothing is saved. */
export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  const rl = await rateLimit(`resume-extract:${user.id}`, 40, 600);
  if (!rl.ok) throw new ApiError(429, "Too many extractions. Try again in a few minutes.");

  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new ApiError(400, "Attach the resume as the `file` field.");
  if (file.size > MAX_RESUME_BYTES) throw new ApiError(413, "File exceeds the 5 MB limit.");
  const buf = Buffer.from(await file.arrayBuffer());
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  // Duplicate check on the resume's own text (email / mobile / identical file) BEFORE the AI call.
  try {
    await precheckResume(user, buf, file.name, { allowPhoneMatch: form?.get("allowPhoneMatch") === "1" });
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) await audit(prisma, user, "Duplicate resume blocked", `${file.name} · ${e.message.slice(0, 160)}`, { ip }).catch(() => undefined);
    throw e;
  }
  try {
    const data = await extractResume(buf, file.name);
    const name = (data as { fullName?: string }).fullName?.trim();
    await audit(prisma, user, "Extracted resume details", `${name || "Unknown name"} · ${file.name}`, { ip }).catch(() => undefined);
    return data;
  } catch (e) {
    await audit(prisma, user, "Unable to extract resume", file.name, { ip }).catch(() => undefined);
    throw e;
  }
});
