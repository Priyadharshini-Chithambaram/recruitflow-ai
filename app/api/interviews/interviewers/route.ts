import { z } from "zod";
import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { rankForApplication } from "@/lib/server/services/interviews";

const q = z.object({ applicationId: z.string().trim().min(1).max(60), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });

/** GET /api/interviews/interviewers?applicationId=&date= — interviewers ranked for this candidate (score breakdown + eligibility). */
export const GET = route(async (req) => {
  await requireUser(["hr"]);
  const { applicationId, date } = q.parse(Object.fromEntries(req.nextUrl.searchParams));
  return rankForApplication(applicationId, date);
});
