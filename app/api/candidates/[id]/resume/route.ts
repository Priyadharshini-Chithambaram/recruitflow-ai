import { NextResponse } from "next/server";
import { clientIp, route } from "@/lib/server/api";
import { ApiError } from "@/lib/server/errors";
import { rateLimit } from "@/lib/server/rate-limit";
import { requireUser } from "@/lib/server/session";
import { removeCandidateResume, replaceCandidateResume, resumeDownload, resumePreview } from "@/lib/server/services/resume-files";

export const runtime = "nodejs";
type P = { id: string };

/**
 * GET /api/candidates/:id/resume → { url, expiresAt, expiresIn, fileName }: a short-lived presigned download link.
 * GET /api/candidates/:id/resume?view=1 → preview: { kind: "pdf", url (inline) } or { kind: "docx", html }.
 */
export const GET = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr", "interviewer"]);
  const out = req.nextUrl.searchParams.get("view") === "1" ? await resumePreview(user, id, clientIp(req)) : await resumeDownload(user, id, clientIp(req));
  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
});

/** PUT /api/candidates/:id/resume — multipart `file`: attach or replace the original resume file (HR). */
export const PUT = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  const rl = await rateLimit(`resume-upload:${user.id}`, 60, 600);
  if (!rl.ok) throw new ApiError(429, "Too many uploads. Try again in a few minutes.");
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) throw new ApiError(400, "Attach the resume as the `file` field.");
  return replaceCandidateResume(user, id, file, clientIp(req));
});

/** DELETE /api/candidates/:id/resume — remove the stored original file; extracted details stay (HR). */
export const DELETE = route<P>(async (req, { id }) => removeCandidateResume(await requireUser(["hr"]), id, clientIp(req)));
