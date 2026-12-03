import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { cancelInterview } from "@/lib/server/services/interviews";
import { cancelSchema } from "@/lib/validation/interview";

/** POST /api/interviews/:id/cancel { reason } — cancels, releases the slot and emails both parties. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return cancelInterview(user, id, await body(req, cancelSchema), clientIp(req));
});
