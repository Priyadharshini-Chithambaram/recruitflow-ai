import { z } from "zod";

/** Invitation lifecycle. Pending = created but no delivery confirmed; Sent = the mail transport accepted it. */
export const INVITATION_STATUSES = ["Pending", "Sent", "Started", "Completed", "Expired", "Revoked"] as const;
export type InvitationStatus = (typeof INVITATION_STATUSES)[number];
export const OPEN_INVITATION_STATUSES: InvitationStatus[] = ["Pending", "Sent", "Started"];

/** "Not Started" is reported when an invitation has no attempt row yet. */
export const ATTEMPT_STATUSES = ["Not Started", "In Progress", "Submitted", "Auto Submitted", "Expired"] as const;
export type AttemptStatus = (typeof ATTEMPT_STATUSES)[number];

/** HR can use "Resend invite" and "Reset assessment" this many times each per application. */
export const REISSUE_LIMIT = 2;

/** Seconds after the deadline during which an in-flight autosave or submit is still accepted (network latency). */
export const DEADLINE_GRACE_SEC = 15;

/** Opaque invitation token as it appears in the link. Format check only — authority comes from the hash lookup. */
export const inviteTokenSchema = z.string().min(8).max(128).regex(/^[A-Za-z0-9_-]+$/);

/** What the candidate types on the portal's first screen (email only); checked against the invited candidate's record. */
export const candidateIdentitySchema = z.object({
  email: z.string({ required_error: "Enter your email address.", invalid_type_error: "Enter your email address." }).trim().min(3, "Enter your email address.").max(254),
});

const id = z.string().trim().min(1).max(64);

export const invitationCreateSchema = z
  .object({
    applicationId: id,
    assessmentId: id,
    /** attempt length; defaults to the assessment's duration */
    durationMin: z.number().int().min(10).max(180).optional(),
    /** revoke the current open invitation for this application + assessment and create a new one */
    replace: z.boolean().default(false),
  })
  .strict();
export type InvitationCreateDTO = z.infer<typeof invitationCreateSchema>;

export const invitationRevokeSchema = z.object({ reason: z.string().trim().min(3).max(500).default("Revoked by HR") }).strict();

const MAX_KEYS = 200;
const limitKeys = (r: Record<string, unknown>) => Object.keys(r).length <= MAX_KEYS;

/** Autosave delta. Only these fields are accepted; candidate/assessment ids, scores and times come from the server. */
export const answersDeltaSchema = z
  .object({
    /** questionId → chosen option index, or null to clear */
    answers: z.record(z.string().max(64), z.number().int().min(0).max(9).nullable()).refine(limitKeys, "Too many answers").default({}),
    /** challengeId → source code */
    code: z.record(z.string().max(64), z.string().max(20_000)).refine((r) => Object.keys(r).length <= 10, "Too many code entries").default({}),
    flagged: z.array(z.string().max(64)).max(MAX_KEYS).optional(),
    currentIndex: z.number().int().min(0).max(1000).optional(),
  })
  .strict();
export type AnswersDelta = z.infer<typeof answersDeltaSchema>;

export const submitSchema = z.object({ final: answersDeltaSchema.optional() }).strict();

export const resultsQuerySchema = z.object({
  jobId: id.optional(),
  assessmentId: id.optional(),
  outcome: z.enum(["passed", "failed", "pending"]).optional(),
  status: z.enum(INVITATION_STATUSES).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(["submitted", "score", "name", "invited"]).default("invited"),
  dir: z.enum(["asc", "desc"]).default("desc"),
});
export type ResultsQuery = z.infer<typeof resultsQuerySchema>;
