import { NextResponse, type NextRequest } from "next/server";
import { appOrigin, clientIp } from "@/lib/server/api";
import { ApiError } from "@/lib/server/errors";
import { log } from "@/lib/server/logger";
import { requireUser } from "@/lib/server/session";
import { googleCallback, OAUTH_STATE_COOKIE } from "@/lib/server/services/meeting-providers";

/**
 * GET /api/settings/meeting-providers/google/callback?code&state — OAuth redirect target.
 * Validates the signed state cookie (same user, unexpired, matching nonce), exchanges the code and
 * stores the refresh token encrypted. Always redirects back to Settings with a result flag.
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ provider: string }> }) {
  const { provider } = await ctx.params;
  const back = new URL("/hr/settings", appOrigin(req));
  back.searchParams.set("tab", "meeting-providers");
  if (provider !== "google") return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const user = await requireUser(["hr"]);
    const sp = req.nextUrl.searchParams;
    await googleCallback(user, { code: sp.get("code"), state: sp.get("state"), error: sp.get("error") }, req.cookies.get(OAUTH_STATE_COOKIE)?.value, appOrigin(req), clientIp(req));
    back.searchParams.set("connected", "google");
  } catch (e) {
    back.searchParams.set("error", e instanceof ApiError ? e.message.slice(0, 300) : "Google sign-in failed unexpectedly.");
    if (!(e instanceof ApiError)) log.error("google_oauth_callback_failed", { err: e instanceof Error ? e.message : "unknown" });
  }
  const res = NextResponse.redirect(back);
  res.cookies.set(OAUTH_STATE_COOKIE, "", { path: "/api/settings/meeting-providers/google", maxAge: 0 });
  return res;
}
