import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { editAssessmentQuestion, removeAssessmentQuestion } from "@/lib/server/services/assessments";
import { questionEditSchema } from "@/lib/validation/assessment";

type P = { id: string; questionId: string };

/** HR review: correct a generated question (Draft assessments only). */
export const PATCH = route<P>(async (req, { id, questionId }) => {
  const user = await requireUser(["hr"]);
  return editAssessmentQuestion(user, id, questionId, await body(req, questionEditSchema), clientIp(req));
});

export const DELETE = route<P>(async (req, { id, questionId }) => {
  const user = await requireUser(["hr"]);
  return removeAssessmentQuestion(user, id, questionId, clientIp(req));
});
