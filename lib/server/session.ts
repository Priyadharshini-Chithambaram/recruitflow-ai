import "server-only";
import { auth } from "@/auth";
import { prisma } from "./db";

export type SessionUser = { id: string; name: string; email: string; role: "admin" | "hr" | "interviewer"; interviewerId?: string; title: string };

export { ApiError } from "./errors";
import { ApiError } from "./errors";

/** Returns the signed-in staff user or throws 401/403. Every route handler calls this. */
export async function requireUser(roles?: SessionUser["role"][]): Promise<SessionUser> {
  const session = await auth();
  const u = session?.user;
  if (!u?.id) throw new ApiError(401, "Unauthorized");
  // The JWT can outlive its account (database reset, user removed or deactivated). Writes would then
  // fail on the createdBy/actor foreign keys with a 500, so check the account and use its current role.
  const row = await prisma.user.findUnique({ where: { id: u.id }, select: { active: true, role: true, name: true, interviewerId: true, title: true } });
  if (!row || !row.active) throw new ApiError(401, "Your session has expired. Please sign in again.");
  const user: SessionUser = { id: u.id, name: row.name, email: u.email ?? "", role: row.role as SessionUser["role"], interviewerId: row.interviewerId ?? undefined, title: row.title };
  if (roles && !roles.includes(user.role) && user.role !== "admin") throw new ApiError(403, "Forbidden");
  return user;
}
