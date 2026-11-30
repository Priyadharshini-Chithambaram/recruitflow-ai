import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { recentActivity } from "@/lib/server/services/activity";

/** GET /api/activity?limit=5[&all=1] — latest recruitment activity (HR). all=1 includes security/housekeeping events. */
export const GET = route(async (req) => {
  await requireUser(["hr"]);
  const url = new URL(req.url);
  const limit = Number(url.searchParams.get("limit")) || 5;
  return recentActivity(limit, url.searchParams.get("all") === "1");
});
