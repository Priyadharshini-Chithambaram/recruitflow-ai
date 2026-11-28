import { appOrigin, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { retryInvitationEmail } from "@/lib/server/services/invitations";

/** HR: retry a failed invitation email with the SAME link (no new invitation, no new token). */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return retryInvitationEmail(user, id, appOrigin(req), clientIp(req));
});
