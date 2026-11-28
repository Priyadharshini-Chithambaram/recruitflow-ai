import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { createCandidate, searchCandidates } from "@/lib/server/services/candidates";
import { createCandidateSchema, listQuerySchema } from "@/lib/validation/candidate";

/** GET /api/candidates?q=&jobId=&stage=&source=&sort=&page=&pageSize= — server-side search (HR). */
export const GET = route(async (req) => {
  await requireUser(["hr"]);
  return searchCandidates(listQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams)));
});

/** POST /api/candidates — candidate + first application in one transaction; 409 on duplicates. */
export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  const { candidate, jobId, confirmNotDuplicate, resumeUpload } = await body(req, createCandidateSchema);
  return createCandidate(user, candidate, jobId, !!confirmNotDuplicate, clientIp(req), resumeUpload);
});
