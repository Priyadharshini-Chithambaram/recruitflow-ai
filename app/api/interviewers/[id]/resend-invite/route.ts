import { appOrigin, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { resendInvitation } from "@/lib/server/services/interviewers";

/** POST /api/interviewers/:id/resend-invite — revokes the open link and emails a new one (fresh 72 h). */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return resendInvitation(user, id, appOrigin(req), clientIp(req));
});
