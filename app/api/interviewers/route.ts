import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { createInterviewer, interviewerInputSchema, listInterviewers } from "@/lib/server/services/interviewers";

/** GET /api/interviewers — interview panel with account status and workload (HR). */
export const GET = route(async () => {
  await requireUser(["hr"]);
  return listInterviewers();
});

/** POST /api/interviewers — profile + inactive account, then emails the activation link. 409 on duplicate email. */
export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  return createInterviewer(user, await body(req, interviewerInputSchema), appOrigin(req), clientIp(req));
});
