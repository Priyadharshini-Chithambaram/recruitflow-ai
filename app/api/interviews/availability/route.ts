import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { findAvailability } from "@/lib/server/services/interviews";
import { availabilityQuerySchema } from "@/lib/validation/interview";

/**
 * GET /api/interviews/availability?applicationId=&kind=&date=&time=&duration=&interviewerId=&excludeInterviewId=
 * Suggested interviewer + slot following the scheduling priority (requested time → other interviewers →
 * nearest time that day → following working days, up to 30). 422 when nothing is free.
 */
export const GET = route(async (req) => {
  const user = await requireUser(["hr"]);
  return findAvailability(user, availabilityQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams)));
});
