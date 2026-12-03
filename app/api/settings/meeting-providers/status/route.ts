import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { providerReadiness } from "@/lib/server/services/meeting-providers";

/** GET /api/settings/meeting-providers/status — which providers can be picked when scheduling (no credentials). */
export const GET = route(async () => {
  await requireUser(["hr"]);
  return providerReadiness();
});
