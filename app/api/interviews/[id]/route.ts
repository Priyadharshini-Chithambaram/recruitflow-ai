import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { getInterview } from "@/lib/server/services/interviews";

/** GET /api/interviews/:id — details, history, feedback and (HR) email deliveries. Interviewers: assigned only. */
export const GET = route<{ id: string }>(async (_req, { id }) => getInterview(await requireUser(["hr", "interviewer"]), id));
