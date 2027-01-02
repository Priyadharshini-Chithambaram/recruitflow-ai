import { appOrigin, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { connectProvider } from "@/lib/server/services/meeting-providers";
import { providerParamSchema } from "@/lib/validation/meeting-providers";

/** POST /api/settings/meeting-providers/:provider/connect — Zoom / Teams: verify the saved credentials. */
export const POST = route<{ provider: string }>(async (req, { provider }) => {
  const user = await requireUser(["hr"]);
  return connectProvider(user, providerParamSchema.parse(provider), appOrigin(req), clientIp(req));
});
