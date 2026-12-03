import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { interviewWorkspace } from "@/lib/server/services/interviews";

/** GET /api/interviews/workspace — interviews, scorecards and interviewer profiles (interviewers: their own only). */
export const GET = route(async () => interviewWorkspace(await requireUser(["hr", "interviewer"])));
