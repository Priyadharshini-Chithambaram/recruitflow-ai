import { z } from "zod";
import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { interviewerCatalogue } from "@/lib/server/services/interviewer-catalogue";

const q = z.object({ department: z.string().trim().max(80).optional() });

/**
 * GET /api/interviewers/catalogue?department= — skills (recommended for the department first, then all
 * others) and domains (suggested = auto-selected, related, other) for the interviewer form.
 */
export const GET = route(async (req) => {
  await requireUser(["hr"]);
  return interviewerCatalogue(q.parse(Object.fromEntries(req.nextUrl.searchParams)).department);
});
