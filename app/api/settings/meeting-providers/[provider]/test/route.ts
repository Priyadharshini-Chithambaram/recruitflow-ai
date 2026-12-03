import { appOrigin, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { assertProviderId, testProvider } from "@/lib/server/services/meeting-providers";

/** POST /api/settings/meeting-providers/:provider/test — calls the provider with the stored credentials and records the status. */
export const POST = route<{ provider: string }>(async (req, { provider }) => {
  const user = await requireUser(["hr"]);
  return testProvider(user, assertProviderId(provider), appOrigin(req), clientIp(req));
});
