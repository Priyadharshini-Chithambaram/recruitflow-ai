import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { getMyInterviewer, updateMyInterviewer } from "@/lib/server/services/interviewers";
import { myInterviewerSchema } from "@/lib/validation/interviewer";

/** GET /api/me/interviewer — the signed-in interviewer's own profile. */
export const GET = route(async () => getMyInterviewer(await requireUser(["interviewer"])));

/** PATCH /api/me/interviewer { skills?, domains?, bio?, maxPerWeek?, availability? } */
export const PATCH = route(async (req) => {
  const user = await requireUser(["interviewer"]);
  return updateMyInterviewer(user, await body(req, myInterviewerSchema), clientIp(req));
});
