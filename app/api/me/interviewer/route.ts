import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { updateMyInterviewer } from "@/lib/server/services/interviews";
import { myInterviewerSchema } from "@/lib/validation/interview";

/** PATCH /api/me/interviewer { skills?, bio?, availability? } — the signed-in interviewer's own profile. */
export const PATCH = route(async (req) => {
  const user = await requireUser(["interviewer"]);
  return updateMyInterviewer(user, await body(req, myInterviewerSchema), clientIp(req));
});
