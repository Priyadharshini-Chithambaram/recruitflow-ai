import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { createJob, listJobs } from "@/lib/server/services/jobs";
import { jobInputSchema } from "@/lib/validation/job";

export const GET = route(async () => {
  await requireUser(["hr", "interviewer"]);
  return listJobs();
});

export const POST = route(async (req) => {
  const user = await requireUser(["hr"]);
  return createJob(user, await body(req, jobInputSchema), clientIp(req));
});
