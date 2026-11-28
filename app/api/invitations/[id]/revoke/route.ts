import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { revokeInvitation } from "@/lib/server/services/invitations";
import { invitationRevokeSchema } from "@/lib/validation/portal";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  const { reason } = await body(req, invitationRevokeSchema);
  return revokeInvitation(user, id, reason, clientIp(req));
});
