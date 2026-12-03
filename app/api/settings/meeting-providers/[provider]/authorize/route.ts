import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { appOrigin, route } from "@/lib/server/api";
import { ApiError, requireUser } from "@/lib/server/session";
import { OAUTH_STATE_COOKIE, googleAuthorization } from "@/lib/server/services/meeting-providers";
import { GOOGLE_CALLBACK_PATH, MEETING_SETTINGS_HREF } from "@/lib/validation/meeting-providers";

/** GET /api/settings/meeting-providers/google/authorize — starts the Google OAuth consent flow (HR/Admin). */
export const GET = route<{ provider: string }>(async (req, { provider }) => {
  if (provider !== "google") throw new ApiError(404, "This provider does not use an authorization step.");
  await requireUser(["hr"]);
  // CSRF protection for the callback: a random state bound to this browser by an httpOnly cookie.
  const state = randomBytes(24).toString("base64url");
  let url: string;
  try {
    url = await googleAuthorization(state);
  } catch (e) {
    const msg = e instanceof ApiError ? e.message : "Could not start the Google authorization.";
    return NextResponse.redirect(new URL(`${MEETING_SETTINGS_HREF}?provider=google&error=${encodeURIComponent(msg)}`, appOrigin(req)));
  }
  const res = NextResponse.redirect(url);
  res.cookies.set(OAUTH_STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: req.nextUrl.protocol === "https:", path: GOOGLE_CALLBACK_PATH, maxAge: 600 });
  return res;
});
