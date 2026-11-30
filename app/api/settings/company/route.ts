import { body, clientIp, route } from "@/lib/server/api";
import { requireUser } from "@/lib/server/session";
import { companySchema, getCompany, saveCompany } from "@/lib/server/services/account";

/** GET /api/settings/company — organisation details (HR). */
export const GET = route(async () => {
  await requireUser(["hr"]);
  return getCompany();
});

/** PUT /api/settings/company { companyName, careersUrl, currency, timeZone } (HR). */
export const PUT = route(async (req) => {
  const user = await requireUser(["hr"]);
  return saveCompany(user, await body(req, companySchema), clientIp(req));
});
