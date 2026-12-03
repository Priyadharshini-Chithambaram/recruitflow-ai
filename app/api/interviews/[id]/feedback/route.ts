import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { submitFeedback } from "@/lib/server/services/interviews";
import { feedbackSchema } from "@/lib/validation/interview";

/** POST /api/interviews/:id/feedback — scorecard from the assigned interviewer only. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["interviewer"]);
  return submitFeedback(user, id, await body(req, feedbackSchema), clientIp(req));
});
