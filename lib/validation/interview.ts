import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Meeting providers                                                    */
/* ------------------------------------------------------------------ */
export const MEETING_PROVIDERS = ["Google Meet", "Zoom", "Microsoft Teams", "Other / Manual", "Onsite"] as const;
export type MeetingProviderLabel = (typeof MEETING_PROVIDERS)[number];
export const PROVIDER_IDS = ["google", "zoom", "teams"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export const PROVIDER_LABEL: Record<ProviderId, Exclude<MeetingProviderLabel, "Onsite" | "Other / Manual">> = { google: "Google Meet", zoom: "Zoom", teams: "Microsoft Teams" };
export const providerIdOf = (label: string): ProviderId | null => (PROVIDER_IDS.find((id) => PROVIDER_LABEL[id] === label) ?? null);
export const isManualProvider = (label: string): boolean => label === "Other / Manual";

const PROVIDER_HOSTS: Record<ProviderId, { test: (host: string) => boolean; hint: string }> = {
  google: { test: (h) => h === "meet.google.com", hint: "https://meet.google.com/…" },
  zoom: { test: (h) => h === "zoom.us" || h.endsWith(".zoom.us") || h === "zoom.com" || h.endsWith(".zoom.com"), hint: "https://<company>.zoom.us/j/…" },
  teams: { test: (h) => h === "teams.microsoft.com" || h === "teams.live.com", hint: "https://teams.microsoft.com/l/meetup-join/…" },
};
export const manualLinkHint = (p: ProviderId) => PROVIDER_HOSTS[p].hint;

/** Why a pasted meeting link for a manual/other provider is not acceptable (null = valid). */
export function customLinkError(raw: string | undefined | null): string | null {
  const v = (raw ?? "").trim();
  if (!v) return "Paste the meeting link.";
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return "Enter a valid meeting URL starting with https://.";
  }
  if (u.protocol !== "https:") return "The meeting link must start with https://.";
  if (u.username || u.password) return "The meeting link must not contain a user name or password.";
  return null;
}

/** Why a pasted meeting link is not acceptable for `provider` (null = valid). */
export function manualLinkError(provider: ProviderId, raw: string | undefined | null): string | null {
  const v = (raw ?? "").trim();
  if (!v) return `Paste the ${PROVIDER_LABEL[provider]} meeting link.`;
  let u: URL;
  try {
    u = new URL(v);
  } catch {
    return "Enter a valid meeting URL starting with https://.";
  }
  if (u.protocol !== "https:") return "The meeting link must start with https://.";
  if (u.username || u.password) return "The meeting link must not contain a user name or password.";
  if (!PROVIDER_HOSTS[provider].test(u.hostname.toLowerCase())) return `That isn't a ${PROVIDER_LABEL[provider]} link (expected ${PROVIDER_HOSTS[provider].hint}).`;
  if (u.pathname.replace(/\/+$/, "") === "") return `The link must point to a specific ${PROVIDER_LABEL[provider]} meeting.`;
  return null;
}

/* ------------------------------------------------------------------ */
/* Scheduling                                                           */
/* ------------------------------------------------------------------ */
export const INTERVIEW_DURATIONS = [30, 45, 60, 90] as const;
export const HR_ASSIGNMENTS = ["self", "other"] as const;
export type HrAssignment = (typeof HR_ASSIGNMENTS)[number];
const date = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "Use a date like 2027-01-15.");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 10:30.");
const duration = z.coerce
  .number()
  .int()
  .refine((d) => (INTERVIEW_DURATIONS as readonly number[]).includes(d), `Duration must be one of ${INTERVIEW_DURATIONS.join(", ")} minutes.`);
const id = z.string().trim().min(1).max(60);
const link = z.string().trim().max(500);

export const scheduleSchema = z
  .object({
    applicationId: id,
    kind: z.enum(["Technical", "HR"]),
    /** required for technical interviews */
    interviewerId: id.optional(),
    /** HR interviews: host it yourself (manual slot choice) or assign another HR user (availability-based) */
    assignment: z.enum(HR_ASSIGNMENTS).optional(),
    /** HR interviews assigned to another HR: that user's id */
    hostUserId: id.optional(),
    /** optional notes for the interviewer (internal; never sent to the candidate) */
    notes: z.string().trim().max(1000).optional(),
    round: z.string().trim().min(2, "Enter a round name.").max(120),
    date,
    time,
    duration,
    provider: z.enum(MEETING_PROVIDERS),
    /** required when the provider is not connected (validated against the provider's domain) */
    meetingLink: link.optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.kind === "Technical" && (v.assignment || v.hostUserId)) ctx.addIssue({ code: "custom", path: ["assignment"], message: "Technical interviews are assigned to an interviewer, not an HR user." });
    if (v.kind === "HR" && v.interviewerId) ctx.addIssue({ code: "custom", path: ["interviewerId"], message: "HR interviews are hosted by an HR user." });
    if (v.kind === "HR" && v.assignment === "other" && !v.hostUserId) ctx.addIssue({ code: "custom", path: ["hostUserId"], message: "Choose the HR interviewer." });
    if (v.kind === "HR" && v.assignment !== "other" && v.hostUserId) ctx.addIssue({ code: "custom", path: ["hostUserId"], message: "An HR interviewer is only chosen with “Assign to another HR”." });
  });
export type ScheduleDTO = z.infer<typeof scheduleSchema>;

export const rescheduleSchema = z
  .object({
    date,
    time,
    duration: duration.optional(),
    /** technical interviews: hand over to another eligible interviewer */
    interviewerId: id.optional(),
    /** HR interviews: reassign to yourself ("self") or to another HR user (`hostUserId`) */
    assignment: z.enum(HR_ASSIGNMENTS).optional(),
    hostUserId: id.optional(),
    /** manual-link interviews: replace the pasted link */
    meetingLink: link.optional(),
    reason: z.string().trim().min(3, "Give a short reason for the change.").max(500),
  })
  .strict()
  .refine((v) => !(v.assignment === "other" && !v.hostUserId), { path: ["hostUserId"], message: "Choose the HR interviewer." });
export type RescheduleDTO = z.infer<typeof rescheduleSchema>;

export const cancelSchema = z
  .object({
    reason: z.string().trim().min(5, "Give a reason (at least 5 characters).").max(500),
    /** cancel locally even though the provider meeting could not be removed */
    force: z.boolean().optional(),
  })
  .strict();
export type CancelDTO = z.infer<typeof cancelSchema>;

export const availabilityQuerySchema = z.object({
  applicationId: id,
  kind: z.enum(["Technical", "HR"]).default("Technical"),
  date,
  time,
  duration,
  /** restrict the search to one interviewer (HR override) */
  interviewerId: id.optional(),
  /** HR interviews: "self" lists every working-hour slot of your own calendar (no suggestions);
   *  "other" searches `hostUserId`'s calendar like a technical interview (no skill matching) */
  assignment: z.enum(HR_ASSIGNMENTS).default("self"),
  hostUserId: id.optional(),
  /** ignore this interview's own booking (rescheduling) */
  excludeInterviewId: id.optional(),
});
export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>;

export const interviewListQuerySchema = z.object({
  status: z.enum(["Scheduled", "Completed", "Cancelled"]).optional(),
  kind: z.enum(["Technical", "HR"]).optional(),
  /** "me": HR interviews hosted by the signed-in user */
  assigned: z.enum(["me"]).optional(),
  from: date.optional(),
  to: date.optional(),
  interviewerId: id.optional(),
  applicationId: id.optional(),
});

/* ------------------------------------------------------------------ */
/* Scorecard                                                            */
/* ------------------------------------------------------------------ */
export const SCORECARD_CRITERIA = ["Technical knowledge", "Problem solving", "Coding ability", "Communication"] as const;
export const RECOMMENDATIONS = ["Strong Hire", "Hire", "No Hire", "Strong No Hire"] as const;
export type RecommendationValue = (typeof RECOMMENDATIONS)[number];
/** Positive recommendations move the application to the HR Round; the others put it On Hold. */
export const isPositiveRecommendation = (r: string) => r === "Hire" || r === "Strong Hire";

export const feedbackSchema = z
  .object({
    ratings: z
      .array(z.object({ skill: z.enum(SCORECARD_CRITERIA), score: z.number().int().min(1, "Rate every criterion 1–5.").max(5) }).strict())
      .length(SCORECARD_CRITERIA.length, "Rate all four criteria.")
      .refine((r) => new Set(r.map((x) => x.skill)).size === SCORECARD_CRITERIA.length, "Rate each criterion exactly once."),
    recommendation: z.enum(RECOMMENDATIONS, { errorMap: () => ({ message: "Choose a recommendation." }) }),
    strengths: z.string().trim().min(5, "Describe at least one strength.").max(2000),
    weaknesses: z.string().trim().min(5, "Describe at least one weakness or risk.").max(2000),
    notes: z.string().trim().min(20, "Write at least 20 characters of notes.").max(5000),
  })
  .strict();
export type FeedbackDTO = z.infer<typeof feedbackSchema>;

/** Overall score (1–5, one decimal) = mean of the criterion ratings. */
export const overallScore = (ratings: { score: number }[]) => Math.round((ratings.reduce((a, r) => a + r.score, 0) / Math.max(1, ratings.length)) * 10) / 10;

/* ------------------------------------------------------------------ */
/* HR interview feedback and final decision                             */
/* ------------------------------------------------------------------ */
const txt = (min: number, max: number, msg: string) => z.string().trim().min(min, msg).max(max);
/** Same fields and rules as the HR interview form on the HR Interview & Decisions page. */
export const hrFeedbackSchema = z
  .object({
    communication: z.number().int().min(1, "Rate communication").max(5),
    experience: z.number().int().min(1, "Rate experience").max(5),
    joiningAvailability: txt(1, 120, "Required"),
    noticePeriod: txt(1, 120, "Required"),
    currentCtc: z.string().trim().max(120).default(""),
    expectedCtc: txt(1, 120, "Required"),
    notes: txt(10, 5000, "At least 10 characters"),
  })
  .strict();
export type HrFeedbackDTO = z.infer<typeof hrFeedbackSchema>;

export const FINAL_DECISIONS = ["Selected", "Rejected", "On Hold"] as const;
export type FinalDecisionOutcome = (typeof FINAL_DECISIONS)[number];
export const decisionSchema = z
  .object({
    outcome: z.enum(FINAL_DECISIONS, { errorMap: () => ({ message: "Choose Selected, Rejected or On Hold." }) }),
    /** required for every outcome; for Rejected it is the rejection reason */
    notes: txt(5, 1000, "Add decision notes (at least 5 characters)."),
  })
  .strict();
export type DecisionDTO = z.infer<typeof decisionSchema>;
