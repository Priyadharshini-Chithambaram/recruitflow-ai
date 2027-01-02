import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { myJobApprovals } from "@/lib/server/services/job-approvals";

/** GET /api/job-approvals — jobs assigned to the signed-in approver (interviewer portal). */
export const GET = route(async () => {
  const user = await requireUser(["interviewer"]);
  return myJobApprovals(user);
});
