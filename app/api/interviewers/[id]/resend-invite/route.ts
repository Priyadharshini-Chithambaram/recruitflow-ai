import { appOrigin, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { resendActivation } from "@/lib/server/services/interviewers";

/** POST /api/interviewers/:id/resend-invite — new activation link for an account that isn't active yet. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return resendActivation(user, id, appOrigin(req), clientIp(req));
});
