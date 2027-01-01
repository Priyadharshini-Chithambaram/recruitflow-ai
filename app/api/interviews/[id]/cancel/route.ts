import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { cancelInterview } from "@/lib/server/services/interviews";
import { cancelSchema } from "@/lib/validation/interview";

/** POST /api/interviews/:id/cancel { reason, force? } — removes the provider meeting first (502 if that fails, unless force). */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return cancelInterview(user, id, await body(req, cancelSchema), appOrigin(req), clientIp(req));
});
