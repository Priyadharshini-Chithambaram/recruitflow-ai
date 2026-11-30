import { clientIp } from "@/lib/server/api";
import { portalRoute } from "@/lib/server/portal-route";
import { savePhoto } from "@/lib/server/services/portal";

export const runtime = "nodejs";

/** Body: { name, email, photo: "data:image/jpeg;base64,…" }. Stores the candidate's captured photo (before the attempt starts). */
export const POST = portalRoute(async (req, token) => savePhoto(token, clientIp(req), await req.json().catch(() => null)));
