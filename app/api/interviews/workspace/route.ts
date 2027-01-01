import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { interviewWorkspace } from "@/lib/server/services/interviews";

/** GET /api/interviews/workspace — interviewers, interviews and feedback for the client store. */
export const GET = route(async () => interviewWorkspace(await requireUser(["hr", "interviewer"])));
