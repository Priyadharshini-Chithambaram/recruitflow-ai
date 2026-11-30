import { clientIp } from "@/lib/server/api";
import { portalRoute } from "@/lib/server/portal-route";
import { runCode } from "@/lib/server/services/portal";

export const runtime = "nodejs";

/** Body: { challengeId, code }. Runs the code against the challenge's sample tests (sandboxed). */
export const POST = portalRoute(async (req, token) => runCode(token, clientIp(req), await req.json().catch(() => null)));
