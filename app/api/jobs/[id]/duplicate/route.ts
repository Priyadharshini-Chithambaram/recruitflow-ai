import { clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { duplicateJob } from "@/lib/server/services/jobs";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return duplicateJob(user, id, clientIp(req));
});
