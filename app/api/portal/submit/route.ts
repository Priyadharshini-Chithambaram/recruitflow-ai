import { body, clientIp } from "@/lib/server/api";
import { portalRoute } from "@/lib/server/portal-route";
import { submitAttempt } from "@/lib/server/services/portal";
import { submitSchema } from "@/lib/validation/portal";

/** Final submit; scored on the server. Repeated submits return the same confirmation. */
export const POST = portalRoute(async (req, token) => {
  const { final } = await body(req, submitSchema);
  return submitAttempt(token, clientIp(req), final);
});
