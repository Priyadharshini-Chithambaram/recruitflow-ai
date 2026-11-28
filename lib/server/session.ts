import "server-only";
import { auth } from "@/auth";

export type SessionUser = { id: string; name: string; email: string; role: "admin" | "hr" | "interviewer"; interviewerId?: string; title: string };

export { ApiError } from "./errors";
import { ApiError } from "./errors";

/** Returns the signed-in staff user or throws 401/403. Every route handler calls this. */
export async function requireUser(roles?: SessionUser["role"][]): Promise<SessionUser> {
  const session = await auth();
  const u = session?.user;
  if (!u?.id) throw new ApiError(401, "Unauthorized");
  const user: SessionUser = { id: u.id, name: u.name ?? "", email: u.email ?? "", role: u.role, interviewerId: u.interviewerId, title: u.title };
  if (roles && !roles.includes(user.role) && user.role !== "admin") throw new ApiError(403, "Forbidden");
  return user;
}
