import { appOrigin, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { testProvider } from "@/lib/server/services/meeting-providers";
import { providerParamSchema } from "@/lib/validation/meeting-providers";

/** POST /api/settings/meeting-providers/:provider/test — live API check; updates status and last-checked time. */
export const POST = route<{ provider: string }>(async (req, { provider }) => {
  const user = await requireUser(["hr"]);
  return testProvider(user, providerParamSchema.parse(provider), appOrigin(req), clientIp(req));
});
