import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { syncWorkflow } from "@/lib/server/services/applications";
import { workflowSyncSchema } from "@/lib/validation/candidate";

/** Transitional: stage effects from modules not yet migrated (assessment, feedback, decision, offer). */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr", "interviewer"]);
  return syncWorkflow(user, id, await body(req, workflowSyncSchema), clientIp(req));
});
