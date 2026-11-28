import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { changeStage } from "@/lib/server/services/applications";
import { stageChangeSchema } from "@/lib/validation/candidate";

/** POST /api/applications/:id/stage { stage, reason } — manual move by HR, recorded in history. */
export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  const { stage, reason } = await body(req, stageChangeSchema);
  return changeStage(user, id, stage, reason, clientIp(req));
});
