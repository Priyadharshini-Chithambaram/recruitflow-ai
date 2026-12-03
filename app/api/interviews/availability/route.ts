import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { findAvailability } from "@/lib/server/services/interviews";
import { availabilityQuerySchema } from "@/lib/validation/interview";

/** GET /api/interviews/availability?applicationId=&kind=&date=&time=&duration=&excludeInterviewId= — ranking, free slots and the automatic pick. */
export const GET = route(async (req) => {
  const user = await requireUser(["hr"]);
  return findAvailability(user, availabilityQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams)));
});
