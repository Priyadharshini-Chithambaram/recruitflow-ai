import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { listHrHosts } from "@/lib/server/services/interviews";

/** GET /api/interviews/hr-hosts — active HR users who can be assigned an HR interview (you excluded). */
export const GET = route(async () => listHrHosts(await requireUser(["hr"])));
