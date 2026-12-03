import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { appOrigin, clientIp, route } from "@/lib/server/api";
import { ApiError, requireUser } from "@/lib/server/session";
import { OAUTH_STATE_COOKIE, googleConnect } from "@/lib/server/services/meeting-providers";
import { GOOGLE_CALLBACK_PATH, MEETING_SETTINGS_HREF } from "@/lib/validation/meeting-providers";

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** GET /api/settings/meeting-providers/google/callback?code=&state= — Google redirects here after consent. */
export const GET = route<{ provider: string }>(async (req, { provider }) => {
  if (provider !== "google") throw new ApiError(404, "Not found");
  const back = (q: Record<string, string>) => {
    const res = NextResponse.redirect(new URL(`${MEETING_SETTINGS_HREF}?${new URLSearchParams({ provider: "google", ...q })}`, appOrigin(req)));
    res.cookies.set(OAUTH_STATE_COOKIE, "", { path: GOOGLE_CALLBACK_PATH, maxAge: 0 });
    return res;
  };
  const user = await requireUser(["hr"]);
  const p = req.nextUrl.searchParams;
  if (p.get("error")) return back({ error: p.get("error") === "access_denied" ? "Google authorization was cancelled." : `Google returned an error: ${p.get("error")}` });
  const state = p.get("state") ?? "";
  const expected = req.cookies.get(OAUTH_STATE_COOKIE)?.value ?? "";
  if (!state || !expected || !same(state, expected)) return back({ error: "The authorization request expired or didn't come from this browser. Click Connect again." });
  const code = p.get("code");
  if (!code) return back({ error: "Google did not return an authorization code." });
  try {
    const account = await googleConnect(user, code, clientIp(req));
    return back({ connected: account });
  } catch (e) {
    return back({ error: e instanceof ApiError ? e.message : "Google authorization failed." });
  }
});
