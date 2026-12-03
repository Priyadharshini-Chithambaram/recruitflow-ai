import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { assertProviderId, saveProvider } from "@/lib/server/services/meeting-providers";
import { providerConfigSchema } from "@/lib/validation/meeting-providers";

/** PUT /api/settings/meeting-providers/:provider { enabled?, values } — saves (encrypted) credentials and the enabled flag. */
export const PUT = route<{ provider: string }>(async (req, { provider }) => {
  const user = await requireUser(["hr"]);
  return saveProvider(user, assertProviderId(provider), await body(req, providerConfigSchema), appOrigin(req), clientIp(req));
});
