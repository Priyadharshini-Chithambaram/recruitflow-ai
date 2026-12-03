import { appOrigin, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { listProviders } from "@/lib/server/services/meeting-providers";

/** GET /api/settings/meeting-providers — connection settings of every provider (secrets are never returned). HR/Admin. */
export const GET = route(async (req) => {
  await requireUser(["hr"]);
  return listProviders(appOrigin(req));
});
