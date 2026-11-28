import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { assessmentWorkspace } from "@/lib/server/services/assessments";
import { invitationWorkspace } from "@/lib/server/services/invitations";

/**
 * Assessments, questions, coding challenges, invitations and results.
 * Answer keys and candidates' chosen answers are included for HR only.
 */
export const GET = route(async () => {
  const user = await requireUser(["hr", "interviewer"]);
  const [a, i] = await Promise.all([assessmentWorkspace(user), invitationWorkspace(user)]);
  return { ...a, ...i };
});
