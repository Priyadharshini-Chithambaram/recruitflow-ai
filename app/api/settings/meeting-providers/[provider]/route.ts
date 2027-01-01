import { appOrigin, clientIp, route } from "@/lib/server/api";
import { ApiError } from "@/lib/server/errors";
import { requireUser } from "@/lib/server/session";
import { disconnectProvider, saveProvider } from "@/lib/server/services/meeting-providers";
import { providerParamSchema } from "@/lib/validation/meeting-providers";

/** PUT /api/settings/meeting-providers/:provider — save credentials (encrypted at rest; blank secret = keep). */
export const PUT = route<{ provider: string }>(async (req, { provider }) => {
  const user = await requireUser(["hr"]);
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new ApiError(400, "Request body must be JSON");
  }
  return saveProvider(user, providerParamSchema.parse(provider), raw, appOrigin(req), clientIp(req));
});

/** DELETE /api/settings/meeting-providers/:provider — revoke (Google), wipe credentials, mark not connected. */
export const DELETE = route<{ provider: string }>(async (req, { provider }) => {
  const user = await requireUser(["hr"]);
  return disconnectProvider(user, providerParamSchema.parse(provider), appOrigin(req), clientIp(req));
});
