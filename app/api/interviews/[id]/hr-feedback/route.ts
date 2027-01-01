import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { submitHrFeedback } from "@/lib/server/services/hr-round";
import { hrFeedbackSchema } from "@/lib/validation/interview";

/**
 * POST /api/interviews/:id/hr-feedback { communication, experience, joiningAvailability, noticePeriod, currentCtc, expectedCtc, notes }
 * The user assigned to host this HR interview only (an HR user, or an interviewer in the Human Resources
 * department), once, after it has started. Completes the interview,
 * stores the evaluation and emails the responsible HR. Does not change the candidate's stage.
 */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr", "interviewer"]);
  return submitHrFeedback(user, id, await body(req, hrFeedbackSchema), appOrigin(req), clientIp(req));
});
