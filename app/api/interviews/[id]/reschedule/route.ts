import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { rescheduleInterview } from "@/lib/server/services/interviews";
import { rescheduleSchema } from "@/lib/validation/interview";

/** POST /api/interviews/:id/reschedule { date, time, duration?, interviewerId?, meetingLink?, reason } */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return rescheduleInterview(user, id, await body(req, rescheduleSchema), appOrigin(req), clientIp(req));
});
