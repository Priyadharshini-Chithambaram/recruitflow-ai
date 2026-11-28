import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { deleteJob, getJob, updateJob } from "@/lib/server/services/jobs";
import { jobPatchSchema } from "@/lib/validation/job";

type P = { id: string };

export const GET = route<P>(async (_req, { id }) => {
  await requireUser(["hr", "interviewer"]);
  return getJob(id);
});

export const PATCH = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  return updateJob(user, id, await body(req, jobPatchSchema), clientIp(req));
});

export const DELETE = route<P>(async (req, { id }) => {
  const user = await requireUser(["hr"]);
  const ext = Math.max(0, Number(req.nextUrl.searchParams.get("externalApplications") ?? 0) || 0);
  return deleteJob(user, id, ext, clientIp(req));
});
