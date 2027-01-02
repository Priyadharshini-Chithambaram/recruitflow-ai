import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { recordDecision } from "@/lib/server/services/hr-round";
import { decisionSchema } from "@/lib/validation/interview";

/**
 * POST /api/applications/:id/decision { outcome: "Selected" | "Rejected" | "On Hold", notes }
 * Responsible HR of the HR interview (or an admin), after the HR feedback. Selected → Offer & Hired.
 */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return recordDecision(user, id, await body(req, decisionSchema), clientIp(req));
});
