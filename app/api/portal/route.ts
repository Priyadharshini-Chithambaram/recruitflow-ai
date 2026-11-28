import { clientIp } from "@/lib/server/api";
import { portalRoute } from "@/lib/server/portal-route";
import { portalOverview } from "@/lib/server/services/portal";

/** Candidate landing data for the invitation in the X-Invitation-Token header. Public; token-gated. */
export const GET = portalRoute((req, token) => portalOverview(token, clientIp(req)));
