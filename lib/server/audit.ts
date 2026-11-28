import "server-only";
import type { Prisma } from "@prisma/client";
import type { SessionUser } from "./session";

type Tx = Prisma.TransactionClient;

/** Non-staff actor, e.g. a candidate acting through an invitation link ({ label: "Candidate · Jane Doe" }). */
export type ExternalActor = { label: string };

/** Append an audit-log row inside the caller's transaction. */
export function audit(
  tx: Tx,
  actor: SessionUser | "System" | ExternalActor,
  action: string,
  target: string,
  extra: { candidateId?: string; applicationId?: string; ip?: string | null } = {},
) {
  return tx.auditLog.create({
    data: {
      actorId: actor === "System" || "label" in actor ? null : actor.id,
      actor: actor === "System" ? "System" : "label" in actor ? actor.label : actor.name,
      action,
      target,
      candidateId: extra.candidateId ?? null,
      applicationId: extra.applicationId ?? null,
      ip: extra.ip ?? null,
    },
  });
}
