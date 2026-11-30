import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { profileSchema, updateProfile } from "@/lib/server/services/account";

/** PATCH /api/me { name, title } — the signed-in user's own profile. */
export const PATCH = route(async (req) => {
  const user = await requireUser();
  return updateProfile(user, await body(req, profileSchema), clientIp(req));
});
