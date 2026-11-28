import { appOrigin, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { runScreening } from "@/lib/server/services/applications";

/** POST /api/applications/:id/screening — score the resume against the job with the configured rules (HR). */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return runScreening(user, id, clientIp(req), appOrigin(req));
});
