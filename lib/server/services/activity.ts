import "server-only";
import { prisma } from "../db";
import { DEFAULT_TZ, utcToZoned } from "../time";

/** Recruitment activity shown on the dashboard and the audit page. Times are "YYYY-MM-DD HH:mm" in DEFAULT_TZ. */
export type ActivityItem = { id: string; at: string; actor: string; action: string; target: string; candidateId: string | null };

/**
 * Security / housekeeping events that are kept in the audit log but are noise in the recruitment
 * activity feed. The full log (all=true) still includes them.
 */
const HIDDEN = [
  "Signed in", "Failed sign-in", "Account locked", "Downloaded resume", "Added note", "Duplicate warning overridden",
  "Assessment eligibility decision", "Assessment invitation email delivery attempt", "Assessment invitation status changed",
  "Edited assessment question", "Removed assessment question", "Created bank question", "Deleted bank question",
  "Created coding challenge", "Updated coding challenge", "Deleted coding challenge", "Retried assessment invitation email",
];

/** Friendlier wording for older/technical action names. */
const RENAME: Record<string, string> = {
  "Created assessment invitation": "Sent assessment invitation",
  "Smart resume upload": "Uploaded resume",
  "Application created": "Added candidate to role",
};

export async function recentActivity(limit: number, all = false): Promise<ActivityItem[]> {
  const rows = await prisma.auditLog.findMany({
    where: all ? {} : { action: { notIn: HIDDEN } },
    orderBy: { at: "desc" },
    take: Math.max(1, Math.min(limit, 500)),
    select: { id: true, at: true, actor: true, action: true, target: true, candidateId: true },
  });
  return rows.map((r) => {
    const z = utcToZoned(r.at, DEFAULT_TZ);
    return { id: r.id, at: `${z.date} ${z.time}`, actor: r.actor, action: RENAME[r.action] ?? r.action, target: r.target, candidateId: r.candidateId };
  });
}
