import type { Application, Invitation } from "@/lib/mock/types";

/**
 * One HR-facing label for "where is this candidate's assessment invitation?", combining the screening
 * outcome, the automatic-invitation outcome, the invitation status and the email delivery state.
 * `reason` explains why an eligible candidate has no delivered invitation.
 */
export type InviteDisplay = {
  label: "Not screened" | "Not eligible" | "Not invited" | "Pending" | "Sending" | "Sent" | "Failed" | "Started" | "Completed" | "Expired" | "Revoked";
  reason?: string;
  invitation?: Invitation;
};

export function inviteDisplay(app: Pick<Application, "screening" | "autoInvite" | "stage">, invitations: Invitation[]): InviteDisplay {
  // newest first: the latest invitation decides
  const inv = [...invitations].sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0];
  if (inv) {
    if (inv.status === "Completed" || inv.status === "Expired" || inv.status === "Revoked" || inv.status === "Started") {
      return { label: inv.status, invitation: inv, reason: inv.status === "Revoked" ? inv.revokedReason : undefined };
    }
    // Pending / Sent: the delivery state is what HR needs to act on
    if (inv.delivery === "Sent") return { label: "Sent", invitation: inv };
    if (inv.delivery === "Failed") return { label: "Failed", invitation: inv, reason: inv.deliveryError };
    if (inv.delivery === "Sending") return { label: "Sending", invitation: inv };
    return { label: "Pending", invitation: inv, reason: "The invitation was created but the email hasn't been sent yet." };
  }
  if (!app.screening) return { label: "Not screened" };
  if (app.screening.decision !== "Eligible" || app.autoInvite?.outcome === "Not eligible") {
    return { label: "Not eligible", reason: `Screening ${app.screening.score}% is below the ${app.screening.threshold}% threshold.` };
  }
  return { label: "Not invited", reason: app.autoInvite?.reason ?? "No invitation has been created yet." };
}
