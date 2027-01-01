import { clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { completeHrInterview } from "@/lib/server/services/interviews";

/** POST /api/interviews/:id/complete — closes an HR interview once HR has recorded the evaluation. */
export const POST = route<{ id: string }>(async (req, { id }) => completeHrInterview(await requireUser(["hr"]), id, clientIp(req)));
