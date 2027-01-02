import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "./auth.config";

const { auth } = NextAuth(authConfig);

// Server-side route protection. Pages redirect; APIs answer 401/403 JSON.
// Public: login page, Auth.js endpoints, candidate portal API (token-gated), account activation API
// (token-gated; the /activate page itself is outside the matcher), health check.
// Route handlers re-check the role themselves (defence in depth); this is the first gate.
export default auth((req) => {
  const { pathname } = req.nextUrl;
  const user = req.auth?.user as { role?: string } | undefined;
  const isApi = pathname.startsWith("/api/");
  const isPublicApi = pathname.startsWith("/api/auth") || pathname.startsWith("/api/portal") || pathname === "/api/activation" || pathname === "/api/activation/verify" || pathname === "/api/health";
  // CSRF defence in depth (session cookies are SameSite=Lax; the portal uses a header token, not cookies):
  // a state-changing API request that declares a foreign Origin is refused.
  if (isApi && !["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    const origin = req.headers.get("origin");
    if (origin && origin !== "null") {
      let host = "";
      try {
        host = new URL(origin).host;
      } catch {}
      if (host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))) return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
    } else if (origin === "null") return NextResponse.json({ error: "Cross-origin request refused" }, { status: 403 });
  }
  if (isApi && isPublicApi) return NextResponse.next();

  const needs = pathname.startsWith("/hr") ? "hr" : pathname.startsWith("/interviewer") ? "interviewer" : null;

  if (!user) {
    if (isApi) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    if (!needs) return NextResponse.next();
    const url = new URL("/", req.nextUrl);
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  if (needs && user.role !== needs && user.role !== "admin") {
    return NextResponse.redirect(new URL(`/${user.role}/dashboard`, req.nextUrl));
  }
  return NextResponse.next();
});

export const config = { matcher: ["/hr/:path*", "/interviewer/:path*", "/api/:path*"] };
