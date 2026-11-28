import { clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { deleteBankQuestion } from "@/lib/server/services/assessments";

export const DELETE = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return deleteBankQuestion(user, id, clientIp(req));
});
