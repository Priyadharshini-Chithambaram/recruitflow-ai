import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { deleteInterviewer, getInterviewer, updateInterviewer } from "@/lib/server/services/interviewers";
import { interviewerUpdateSchema } from "@/lib/validation/interviewer";

/** GET /api/interviewers/:id — profile, account status, invitation history and interviews. */
export const GET = route<{ id: string }>(async (_req, { id }) => {
  await requireUser(["hr"]);
  return getInterviewer(id);
});

/** PATCH /api/interviewers/:id — edit the profile; `active` deactivates / reactivates an activated account. */
export const PATCH = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return updateInterviewer(user, id, await body(req, interviewerUpdateSchema), appOrigin(req), clientIp(req));
});

/** DELETE /api/interviewers/:id — refused (409) when the interviewer has any interview history. */
export const DELETE = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return deleteInterviewer(user, id, clientIp(req));
});
