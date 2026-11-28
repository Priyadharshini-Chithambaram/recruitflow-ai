import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { setJobStatus } from "@/lib/server/services/jobs";
import { jobStatusSchema } from "@/lib/validation/job";

export const POST = route<{ id: string }>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  const { status } = await body(req, jobStatusSchema);
  return setJobStatus(user, id, status, clientIp(req));
});
