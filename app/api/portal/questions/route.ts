import { clientIp } from "@/lib/server/api";
import { portalRoute } from "@/lib/server/portal-route";
import { portalQuestions } from "@/lib/server/services/portal";

/** Questions for the running attempt — never includes answer keys. */
export const GET = portalRoute((req, token) => portalQuestions(token, clientIp(req)));
