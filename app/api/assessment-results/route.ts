import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { listResults } from "@/lib/server/services/invitations";
import { resultsQuerySchema } from "@/lib/validation/portal";

/** Invitations with attempt and score, filterable and sortable. HR only. */
export const GET = route(async (req) => {
  await requireUser(["hr"]);
  return listResults(resultsQuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams)));
});
