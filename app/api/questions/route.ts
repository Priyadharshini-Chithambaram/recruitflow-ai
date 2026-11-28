import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { createBankQuestion } from "@/lib/server/services/assessments";
import { questionInputSchema } from "@/lib/validation/assessment";

export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  return createBankQuestion(user, await body(req, questionInputSchema), clientIp(req));
});
