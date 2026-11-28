import { body, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { findDuplicates } from "@/lib/server/services/candidates";
import { prisma } from "@/lib/server/db";
import { duplicateCheckSchema } from "@/lib/validation/candidate";

/** POST /api/candidates/duplicates — check email / phone / LinkedIn / name before saving (HR). */
export const POST = route(async (req) => {
  await requireUser(["hr"]);
  return { duplicates: await findDuplicates(prisma, await body(req, duplicateCheckSchema)) };
});
