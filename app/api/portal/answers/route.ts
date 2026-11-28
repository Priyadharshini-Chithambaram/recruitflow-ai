import { ApiError } from "@/lib/server/errors";
import { clientIp } from "@/lib/server/api";
import { portalRoute } from "@/lib/server/portal-route";
import { saveAnswers } from "@/lib/server/services/portal";

/** Autosave a delta of answers / code / flags. Validated against the attempt's own questions. */
export const PUT = portalRoute(async (req, token) => {
  const raw = await req.json().catch(() => {
    throw new ApiError(400, "Request body must be JSON");
  });
  return saveAnswers(token, clientIp(req), raw);
});
