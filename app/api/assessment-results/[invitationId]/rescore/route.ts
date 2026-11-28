import { clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { rescoreAttempt } from "@/lib/server/services/attempts";

/** Retry scoring for a closed attempt whose scoring failed (answers were kept). */
export const POST = route<{ invitationId: string }>(async (req, { invitationId }) => {
  const user = await requireUser(["hr"]);
  return rescoreAttempt(user, invitationId, clientIp(req));
});
