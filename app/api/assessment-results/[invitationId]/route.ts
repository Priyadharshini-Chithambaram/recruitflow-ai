import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { resultDetail } from "@/lib/server/services/invitations";

/** Per-question review including answer keys, plus the audit trail. HR only. */
export const GET = route<{ invitationId: string }>(async (_req, { invitationId }) => {
  await requireUser(["hr"]);
  return resultDetail(invitationId);
});
