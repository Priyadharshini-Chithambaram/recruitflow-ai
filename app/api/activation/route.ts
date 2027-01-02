import { body, clientIp, route } from "@/lib/server/api";
import { activateAccount } from "@/lib/server/services/interviewers";
import { activateSchema } from "@/lib/validation/interviewer";

// Public (token-gated): the invitee has no session yet. Rate-limited per IP.

/** POST /api/activation { token, password, confirmPassword } — sets the password and activates the account. */
export const POST = route(async (req) => activateAccount(await body(req, activateSchema), clientIp(req)));
