import { route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { workspace } from "@/lib/server/services/candidates";

/** Role-scoped candidates + applications used to hydrate the client store. */
export const GET = route(async () => workspace(await requireUser(["hr", "interviewer"])));
