import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { deleteCandidate, getCandidate, updateCandidate } from "@/lib/server/services/candidates";
import { candidatePatchSchema } from "@/lib/validation/candidate";

type P = { id: string };

export const GET = route<P>(async (_req, { id }) => getCandidate(await requireUser(["hr", "interviewer"]), id));

export const PATCH = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return updateCandidate(user, id, await body(req, candidatePatchSchema), clientIp(req));
});

export const DELETE = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return deleteCandidate(user, id, clientIp(req));
});
