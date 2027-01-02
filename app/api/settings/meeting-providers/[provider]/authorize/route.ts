import { NextResponse } from "next/server";
import { appOrigin, route } from "@/lib/server/api";
import { ApiError } from "@/lib/server/errors";
import { requireUser } from "@/lib/server/session";
import { googleAuthorize, OAUTH_STATE_COOKIE } from "@/lib/server/services/meeting-providers";

/** GET /api/settings/meeting-providers/google/authorize — redirect to Google consent (signed, user-bound state cookie). */
export const GET = route<{ provider: string }>(async (req, { provider }) => {
  if (provider !== "google") throw new ApiError(404, "Not found");
  const user = await requireUser(["hr"]);
  const { url, cookie, maxAge } = await googleAuthorize(user, appOrigin(req));
  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_STATE_COOKIE, cookie, { httpOnly: true, secure: appOrigin(req).startsWith("https://"), sameSite: "lax", path: "/api/settings/meeting-providers/google", maxAge });
  return res;
});
