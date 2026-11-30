import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { changePassword, passwordSchema } from "@/lib/server/services/account";

/** POST /api/me/password { currentPassword, newPassword } — change the signed-in user's password. */
export const POST = route(async (req) => {
  const user = await requireUser();
  return changePassword(user, await body(req, passwordSchema), clientIp(req));
});
