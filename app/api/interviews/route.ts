import { NextResponse } from "next/server";
import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { listInterviews, scheduleInterview } from "@/lib/server/services/interviews";
import { interviewListQuerySchema, scheduleSchema } from "@/lib/validation/interview";

/** GET /api/interviews?status=&kind=&assigned=me&from=&to=&interviewerId=&applicationId= — HR: all; interviewer: own only. */
export const GET = route(async (req) => {
  const user = await requireUser(["hr", "interviewer"]);
  return listInterviews(user, interviewListQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams)));
});

/**
 * POST /api/interviews — schedule. Re-validates availability inside the booking transaction; creates the
 * provider meeting when the provider is connected (otherwise a validated manual link is required) and
 * emails both participants after the booking is saved.
 */
export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  const out = await scheduleInterview(user, await body(req, scheduleSchema), appOrigin(req), clientIp(req));
  return NextResponse.json(out, { status: 201 });
});
