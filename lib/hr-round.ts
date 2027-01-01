// HR Round rules shared by the server (enforcement) and the UI (which action to show). Pure: no I/O.
//
// Flow: Technical passed → Schedule HR interview (assign to myself / another HR) → interview → the
// assigned HR submits feedback → the responsible HR (or an admin) decides Selected / Rejected / On Hold.
// Assigning someone as HR interviewer never gives them the decision; the interviewer's feedback never
// decides by itself.
import type { Application, Interview } from "@/lib/mock/types";

type Iv = Pick<Interview, "id" | "kind" | "status" | "feedback" | "date" | "time" | "hostUserId" | "responsibleUserId" | "createdAt"> & { startsAt?: string };
type App = Pick<Application, "id" | "stage" | "status" | "hrEvaluation" | "decision">;
export type Viewer = { id: string; role: string };

const startMs = (iv: Iv) => (iv.startsAt ? Date.parse(iv.startsAt) : Date.parse(`${iv.date}T${iv.time}:00+05:30`));
/** Scheduled and already started: the interview has taken place and its feedback is due. */
export const isFeedbackDue = (iv: Iv, now = Date.now()) => iv.status === "Scheduled" && iv.feedback === "Pending" && startMs(iv) <= now;
export const isUpcoming = (iv: Iv, now = Date.now()) => iv.status === "Scheduled" && startMs(iv) > now;

/** List status used by the Interviews filters. */
export type ListStatus = "Scheduled" | "Feedback Pending" | "Completed" | "Cancelled";
export const listStatusOf = (iv: Iv, now = Date.now()): ListStatus => (iv.status === "Scheduled" ? (startMs(iv) <= now ? "Feedback Pending" : "Scheduled") : iv.status);

/** The application's current HR interview: the open one, else the one the evaluation points at, else the latest. */
export function currentHrInterview<T extends Iv>(app: Pick<App, "hrEvaluation">, ivs: T[]): T | undefined {
  const hr = ivs.filter((i) => i.kind === "HR");
  return hr.find((i) => i.status === "Scheduled") ?? (app.hrEvaluation?.interviewId ? hr.find((i) => i.id === app.hrEvaluation!.interviewId) : undefined) ?? [...hr].sort((a, b) => startMs(b) - startMs(a))[0];
}

/** Why `viewer` can't submit HR feedback for `iv` (null = allowed). */
export function hrFeedbackBlock(iv: Iv, viewer: Viewer, app: Pick<App, "stage" | "hrEvaluation">, now = Date.now()): string | null {
  if (iv.kind !== "HR") return "This is a technical interview; its interviewer submits the scorecard.";
  if (iv.status === "Cancelled") return "This interview was cancelled, so feedback can't be submitted.";
  if (iv.status === "Completed" || iv.feedback === "Submitted" || app.hrEvaluation) return "HR feedback has already been submitted.";
  if (iv.hostUserId !== viewer.id) return "Only the HR interviewer assigned to this interview can submit its feedback.";
  if (startMs(iv) > now) return "Feedback opens when the interview starts.";
  if (app.stage !== "HR Round") return `The application is no longer in the HR Round (now ${app.stage}).`;
  return null;
}

/** Who may decide: the responsible HR of the current HR interview, or an admin. Older evaluations without an interview: any HR. */
export function canDecide(viewer: Viewer, hrIv: Pick<Iv, "responsibleUserId"> | undefined) {
  return viewer.role === "admin" || !hrIv?.responsibleUserId || hrIv.responsibleUserId === viewer.id;
}

/** Why the final decision can't be recorded now (null = allowed; permission is checked separately). */
export function decisionBlock(app: App, hrIv: Iv | undefined): string | null {
  if (app.stage === "Offer" || app.stage === "Hired") return "The candidate was already selected.";
  if (app.stage === "Rejected") return "The candidate was already rejected.";
  if (app.stage !== "HR Round") return "The final decision is made in the HR Round.";
  if (hrIv?.status === "Scheduled") return "Wait for the HR interview feedback before deciding.";
  if (!app.hrEvaluation) return "Submit the HR interview feedback before making the final decision.";
  return null;
}

export type HrRoundState =
  | "not_reached"
  | "schedule"
  | "schedule_again"
  | "scheduled"
  | "feedback_mine"
  | "feedback_other"
  | "decision_pending"
  | "on_hold"
  | "selected"
  | "rejected";

/** Which HR-interview step the application is at, from `viewer`'s point of view (candidate details page). */
export function hrRoundState(app: App, ivs: Iv[], viewer: Viewer, now = Date.now()): { state: HrRoundState; interview?: Iv } {
  const iv = currentHrInterview(app, ivs);
  if (app.stage === "Offer" || app.stage === "Hired") return { state: "selected", interview: iv };
  if (app.stage === "Rejected") return { state: app.decision?.outcome === "Rejected" ? "rejected" : "not_reached", interview: iv };
  if (app.stage !== "HR Round") return { state: "not_reached" };
  if (app.decision?.outcome === "On Hold") return { state: "on_hold", interview: iv };
  if (app.hrEvaluation) return { state: "decision_pending", interview: iv };
  if (!iv) return { state: "schedule" };
  if (iv.status === "Cancelled") return { state: "schedule_again", interview: iv };
  if (isFeedbackDue(iv, now)) return { state: iv.hostUserId === viewer.id ? "feedback_mine" : "feedback_other", interview: iv };
  if (iv.status === "Scheduled") return { state: "scheduled", interview: iv };
  return { state: "decision_pending", interview: iv };
}

/** The interviews a signed-in interviewer conducts: technical ones by profile, HR ones they host by account. */
export const conducts = (i: Pick<Interview, "kind" | "interviewerId" | "hostUserId">, user: { id: string; interviewerId?: string }) =>
  (!!user.interviewerId && i.interviewerId === user.interviewerId) || (i.kind === "HR" && !!i.hostUserId && i.hostUserId === user.id);
