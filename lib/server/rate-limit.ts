import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { qualified } from "./db-schema";

/**
 * Fixed-window rate limiter stored in Postgres so it holds across every app instance.
 * Atomic single-statement upsert, so there is no read-modify-write race.
 */
export async function rateLimit(key: string, limit: number, windowSec: number): Promise<{ ok: boolean; remaining: number; resetAt: Date }> {
  const T = Prisma.raw(qualified("RateLimit"));
  const rows = await prisma.$queryRaw<{ count: number; resetAt: Date }[]>`
    INSERT INTO ${T} AS rl ("key", "count", "resetAt")
    VALUES (${key}, 1, now() + make_interval(secs => ${windowSec}::double precision))
    ON CONFLICT ("key") DO UPDATE SET
      "count"   = CASE WHEN rl."resetAt" < now() THEN 1 ELSE rl."count" + 1 END,
      "resetAt" = CASE WHEN rl."resetAt" < now() THEN now() + make_interval(secs => ${windowSec}::double precision) ELSE rl."resetAt" END
    RETURNING "count", "resetAt"`;
  const { count, resetAt } = rows[0];
  return { ok: count <= limit, remaining: Math.max(0, limit - count), resetAt };
}

/** True when `key` has already reached `limit` hits in its current window (does not count a hit). */
export async function isLimited(key: string, limit: number): Promise<boolean> {
  const row = await prisma.rateLimit.findUnique({ where: { key } });
  return !!row && row.resetAt > new Date() && row.count >= limit;
}

/** Record one hit against `key` (used for failure-only limits such as sign-in attempts). */
export async function hit(key: string, windowSec: number, limit = Number.MAX_SAFE_INTEGER) {
  return rateLimit(key, limit, windowSec);
}
