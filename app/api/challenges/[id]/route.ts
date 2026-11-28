import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { deleteChallenge, updateChallenge } from "@/lib/server/services/assessments";
import { challengePatchSchema } from "@/lib/validation/assessment";

type P = { id: string };

export const PATCH = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return updateChallenge(user, id, await body(req, challengePatchSchema), clientIp(req));
});

export const DELETE = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return deleteChallenge(user, id, clientIp(req));
});
