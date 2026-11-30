import { clientIp } from "@/lib/server/api";
import { portalRoute } from "@/lib/server/portal-route";
import { verifyIdentity } from "@/lib/server/services/portal";

/** Body: { name, email }. 200 when they match the invited candidate; 403 otherwise (failures are rate-limited). */
export const POST = portalRoute(async (req, token) => verifyIdentity(token, clientIp(req), await req.json().catch(() => null)));
