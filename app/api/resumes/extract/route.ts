import { route } from "@/lib/server/api";
import { ApiError } from "@/lib/server/errors";
import { rateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/server/session";
import { MAX_RESUME_BYTES, extractResume } from "@/lib/server/services/resume-extract";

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
  return extractResume(buf, file.name);
});
