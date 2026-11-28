import { appOrigin, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { resendInvitation } from "@/lib/server/services/invitations";

/** Issue a new link for an unstarted invitation (the previous link stops working) and try to email it. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return resendInvitation(user, id, appOrigin(req), clientIp(req));
});
