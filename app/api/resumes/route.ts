import { route } from "@/lib/server/api";
import { ApiError } from "@/lib/server/errors";
import { rateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/server/session";
import { storeUploadedResume } from "@/lib/server/services/resume-files";

export const runtime = "nodejs";

/** POST /api/resumes — multipart `file` (PDF/DOCX ≤ 5 MB) → stored in the private bucket; returns an upload receipt (HR). */
export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  const rl = await rateLimit(`resume-upload:${user.id}`, 60, 600);
  if (!rl.ok) throw new ApiError(429, "Too many uploads. Try again in a few minutes.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new ApiError(400, "Attach the resume as the `file` field.");
  return storeUploadedResume(user, file);
});
