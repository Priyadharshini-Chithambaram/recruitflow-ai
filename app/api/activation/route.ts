import { z } from "zod";
import { body, clientIp, route } from "@/lib/server/api";
import { activateAccount, activateSchema, checkActivation } from "@/lib/server/services/interviewers";

// Public (token-gated): the invitee has no session yet.

/** GET /api/activation?token= — validates the link and returns the invitee's name and email. */
export const GET = route(async (req) => {
  const token = z.string().min(10).max(200).parse(req.nextUrl.searchParams.get("token") ?? "");
  return checkActivation(token, clientIp(req));
});

/** POST /api/activation { token, password, confirmPassword } — sets the password and activates the account. */
export const POST = route(async (req) => activateAccount(await body(req, activateSchema), clientIp(req)));
