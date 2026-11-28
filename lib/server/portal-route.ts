import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { ApiError } from "./errors";
import { route } from "./api";

export const TOKEN_HEADER = "x-invitation-token";
const MAX_BODY = 256 * 1024;

/**
 * Candidate-portal route: the invitation token comes from a request header (not the URL, not a
 * cookie), responses are never cached, and request bodies are size-limited.
 */
export function portalRoute(fn: (req: NextRequest, token: string | null) => Promise<unknown>) {
  return route(async (req) => {
    if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) throw new ApiError(413, "Request too large");
    const out = await fn(req, req.headers.get(TOKEN_HEADER));
    const res = NextResponse.json(out ?? { ok: true });
    res.headers.set("Cache-Control", "no-store");
    res.headers.set("Referrer-Policy", "no-referrer");
    return res;
  });
}
