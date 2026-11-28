import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { createInvitation, listInvitations } from "@/lib/server/services/invitations";
import { invitationCreateSchema } from "@/lib/validation/portal";

export const GET = route(async (req) => {
  await requireUser(["hr"]);
  const sp = req.nextUrl.searchParams;
  return listInvitations({ applicationId: sp.get("applicationId") ?? undefined, assessmentId: sp.get("assessmentId") ?? undefined });
});

/** Invite a candidate (application) to an Active assessment of the same job. Returns the link once. */
export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  return createInvitation(user, await body(req, invitationCreateSchema), appOrigin(req), clientIp(req));
});
