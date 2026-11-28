import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { createChallenge } from "@/lib/server/services/assessments";
import { challengeInputSchema } from "@/lib/validation/assessment";

export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  return createChallenge(user, await body(req, challengeInputSchema), clientIp(req));
});
