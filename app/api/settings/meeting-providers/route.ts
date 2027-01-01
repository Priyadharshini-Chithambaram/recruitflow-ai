import { appOrigin, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { listProviders } from "@/lib/server/services/meeting-providers";

/** GET /api/settings/meeting-providers — status and masked configuration (no secrets or tokens). */
export const GET = route(async (req) => {
  await requireUser(["hr"]);
  return listProviders(appOrigin(req));
});
