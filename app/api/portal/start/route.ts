import { clientIp } from "@/lib/server/api";
import { portalRoute } from "@/lib/server/portal-route";
import { startAttempt } from "@/lib/server/services/portal";

/** Start (or resume) the attempt. Idempotent; the deadline is fixed on the server. */
export const POST = portalRoute((req, token) => startAttempt(token, clientIp(req)));
