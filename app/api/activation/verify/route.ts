import { z } from "zod";
import { body, clientIp, route } from "@/lib/server/api";
import { checkActivation } from "@/lib/server/services/interviewers";
import { activationTokenSchema } from "@/lib/validation/interviewer";

// Public (token-gated). The token travels in the body (never in a URL), so it doesn't reach access logs.

/** POST /api/activation/verify { token } — 200 { name, email, expiresAt } | 404 invalid | 410 used / replaced / expired. */
export const POST = route(async (req) => {
  const { token } = await body(req, z.object({ token: activationTokenSchema }).strict());
  return checkActivation(token, clientIp(req));
});
