import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { createApplication, listApplications } from "@/lib/server/services/applications";
import { createApplicationSchema } from "@/lib/validation/candidate";

/** GET /api/applications?jobId=… or ?candidateId=… (HR) */
export const GET = route(async (req) => {
  await requireUser(["hr"]);
  const sp = req.nextUrl.searchParams;
  return listApplications({ jobId: sp.get("jobId") ?? undefined, candidateId: sp.get("candidateId") ?? undefined });
});

/** POST /api/applications — associate an existing candidate with another job (409 if already applied). */
export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  const { candidateId, jobId } = await body(req, createApplicationSchema);
  return createApplication(user, candidateId, jobId, clientIp(req));
});
