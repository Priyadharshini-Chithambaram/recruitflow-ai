import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { setAssessmentStatus } from "@/lib/server/services/assessments";
import { assessmentStatusSchema } from "@/lib/validation/assessment";

export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  const { status, externalUse } = await body(req, assessmentStatusSchema);
  return setAssessmentStatus(user, id, status, externalUse, clientIp(req));
});
