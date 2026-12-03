import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { scheduleInterview } from "@/lib/server/services/interviews";
import { scheduleSchema } from "@/lib/validation/interview";

/** POST /api/interviews — books the interview after re-checking availability, then emails candidate and interviewer. */
export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  return scheduleInterview(user, await body(req, scheduleSchema), clientIp(req));
});
