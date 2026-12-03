import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { deleteInterviewer, interviewerPatchSchema, updateInterviewer } from "@/lib/server/services/interviewers";

type P = { id: string };

export const PATCH = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return updateInterviewer(user, id, await body(req, interviewerPatchSchema), clientIp(req));
});

export const DELETE = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return deleteInterviewer(user, id, clientIp(req));
});
