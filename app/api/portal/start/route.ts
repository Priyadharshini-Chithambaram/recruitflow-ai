import { clientIp } from "@/lib/server/api";
import { portalRoute } from "@/lib/server/portal-route";
import { startAttempt } from "@/lib/server/services/portal";

/** Start (or resume) the attempt. Body: { name, email } — re-checked against the invitation. Idempotent; the deadline is fixed on the server. */
export const POST = portalRoute(async (req, token) => startAttempt(token, clientIp(req), await req.json().catch(() => null)));
