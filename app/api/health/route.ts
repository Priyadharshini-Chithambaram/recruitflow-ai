import { NextResponse } from "next/server";
import { prisma } from "@/lib/server/db";
import { mailStatus } from "@/lib/server/email";

export const dynamic = "force-dynamic";

/**
 * Liveness + DB readiness probe for load balancers / uptime monitors. No sensitive data: email is
 * reported only as configured / not configured and the transport kind (smtp | json | off).
 */
export async function GET() {
  const m = mailStatus();
  const email = { configured: m.configured, transport: m.transport };
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json({ ok: true, db: "up", email });
  } catch {
    return NextResponse.json({ ok: false, db: "down", email }, { status: 503 });
  }
}
