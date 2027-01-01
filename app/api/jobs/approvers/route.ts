import { z } from "zod";
import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { listApprovers } from "@/lib/server/services/job-approvals";

const q = z.object({ department: z.string().trim().min(1).max(80), jobId: z.string().trim().max(40).optional() });

/**
 * GET /api/jobs/approvers?department=&jobId= — activated interviewers in that department with
 * "Can approve jobs", excluding the signed-in user and the job's creator.
 */
export const GET = route(async (req) => {
  const user = await requireUser(["hr"]);
  const { department, jobId } = q.parse(Object.fromEntries(req.nextUrl.searchParams));
  return listApprovers(user, department, jobId);
});
