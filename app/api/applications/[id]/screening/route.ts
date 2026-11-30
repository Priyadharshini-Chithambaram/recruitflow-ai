import { appOrigin, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { runScreening } from "@/lib/server/services/applications";

export const runtime = "nodejs";
// eligible candidates may trigger AI generation of a new pool assessment before the invitation is sent
export const maxDuration = 180;

/** POST /api/applications/:id/screening — score the resume against the job with the configured rules (HR). */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return runScreening(user, id, clientIp(req), appOrigin(req));
});
