import "server-only";
import { Prisma } from "@prisma/client";
import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodTypeAny, type z } from "zod";
import { ApiError } from "./errors";
import { log } from "./logger";

type Ctx<P> = { params: Promise<P> };

/**
 * Wraps a route handler with consistent error handling:
 *  - ApiError → its status + message
 *  - ZodError → 400 with field errors
 *  - Prisma unique violation → 409, missing row → 404, constraint/exclusion violation → 409
 *  - anything else → 500 with an opaque reference id (details only in server logs)
 */
export function route<P = Record<string, never>>(fn: (req: NextRequest, params: P) => Promise<unknown>) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      const out = await fn(req, (await ctx?.params) as P);
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      return toErrorResponse(e, req);
    }
  };
}

export function toErrorResponse(e: unknown, req?: NextRequest) {
  if (e instanceof ApiError) return NextResponse.json({ error: e.message, details: e.details }, { status: e.status });
  if (e instanceof ZodError) return NextResponse.json({ error: "Validation failed", details: e.flatten() }, { status: 400 });
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") return NextResponse.json({ error: "A record with these details already exists." }, { status: 409 });
    if (e.code === "P2025") return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (e.code === "P2003") return NextResponse.json({ error: "This record is referenced by other records." }, { status: 409 });
  }
  const msg = e instanceof Error ? e.message : String(e);
  if (/interview_(host_)?no_overlap|exclusion constraint/i.test(msg)) return NextResponse.json({ error: "That time overlaps an existing interview." }, { status: 409 });
  if (/violates check constraint/i.test(msg)) return NextResponse.json({ error: "Invalid value." }, { status: 400 });
  const ref = Math.random().toString(36).slice(2, 10);
  log.error("api_error", { ref, path: req?.nextUrl.pathname, method: req?.method, error: msg, stack: e instanceof Error ? e.stack : undefined });
  return NextResponse.json({ error: "Something went wrong.", ref }, { status: 500 });
}

export async function body<S extends ZodTypeAny>(req: NextRequest, schema: S): Promise<z.output<S>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new ApiError(400, "Request body must be JSON");
  }
  return schema.parse(json);
}

export const clientIp = (req: NextRequest) => req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;

/**
 * Public origin for links in emails. APP_URL (server env, e.g. https://talentflow.example.com) wins,
 * so a spoofed Host header can't change where invitation links point; otherwise the request origin.
 */
export const appOrigin = (req: NextRequest) => (process.env.APP_URL?.trim().replace(/\/$/, "") || req.nextUrl.origin);
