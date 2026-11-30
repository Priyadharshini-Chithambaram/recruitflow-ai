import { z } from "zod";
import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { reissueAssessment } from "@/lib/server/services/invitations";

export const runtime = "nodejs";

const schema = z.object({ kind: z.enum(["resend", "reset"]) }).strict();

/**
 * POST /api/applications/:id/reissue { kind: "resend" | "reset" } — HR gives the candidate a new
 * assessment (new questions + coding from the job's pool) with a new 24-hour link. Max 2 of each.
 */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  const { kind } = await body(req, schema);
  return reissueAssessment(user, id, kind, appOrigin(req), clientIp(req));
});
