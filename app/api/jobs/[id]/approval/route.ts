import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { actOnJobApproval, approvalHistory } from "@/lib/server/services/job-approvals";
import { jobApprovalSchema } from "@/lib/validation/job";

type P = { id: string };

/** GET /api/jobs/:id/approval — approval history (HR, or the approver it was assigned to). */
export const GET = route<P>(async (_req, { id }) => {
  const user = await requireUser(["hr", "interviewer"]);
  return approvalHistory(user, id);
});

/**
 * POST /api/jobs/:id/approval { action, ... }
 *   submit { approverUserId, note? } · withdraw — HR
 *   approve { note? } · request_changes { note } · reject { note } — the assigned approver
 *   override { note } — admin, with a reason
 * Permissions and states are checked in the service.
 */
export const POST = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr", "interviewer"]);
  return actOnJobApproval(user, id, await body(req, jobApprovalSchema), appOrigin(req), clientIp(req));
});
