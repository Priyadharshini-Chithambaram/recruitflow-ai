import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { getScorecard } from "@/lib/server/services/interviews";

/** GET /api/interviews/:id/scorecard — criteria, recommendation options and whether feedback can be submitted now. */
export const GET = route<{ id: string }>(async (_req, { id }) => getScorecard(await requireUser(["hr", "interviewer"]), id));
