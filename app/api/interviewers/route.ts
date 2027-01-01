import { NextResponse } from "next/server";
import { appOrigin, body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { createInterviewer, listInterviewers } from "@/lib/server/services/interviewers";
import { interviewerCreateSchema, interviewerListQuerySchema } from "@/lib/validation/interviewer";

/** GET /api/interviewers?q=&status=&skill=&domain= — HR directory with account status and interview counts. */
export const GET = route(async (req) => {
  await requireUser(["hr"]);
  return listInterviewers(interviewerListQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams)));
});

/** POST /api/interviewers — creates the profile + an inactive login account and emails a 72 h activation link. */
export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  const out = await createInterviewer(user, await body(req, interviewerCreateSchema), appOrigin(req), clientIp(req));
  return NextResponse.json(out, { status: 201 });
});
