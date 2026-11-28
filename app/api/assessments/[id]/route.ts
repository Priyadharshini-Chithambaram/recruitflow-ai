import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { deleteAssessment, getAssessment, updateAssessment } from "@/lib/server/services/assessments";
import { assessmentUpdateSchema } from "@/lib/validation/assessment";

type P = { id: string };

export const GET = route<P>(async (_req, { id }) => {
  await requireUser(["hr"]);
  return getAssessment(id);
});

export const PUT = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return updateAssessment(user, id, await body(req, assessmentUpdateSchema), clientIp(req));
});

export const DELETE = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  const ext = Math.max(0, Number(req.nextUrl.searchParams.get("externalResults") ?? 0) || 0);
  return deleteAssessment(user, id, ext, clientIp(req));
});
