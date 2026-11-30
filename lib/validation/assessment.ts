// Shared (client + server) validation for the question bank, coding challenges and assessments.
import { z } from "zod";
import { CATEGORIES, countsSchema } from "./job";

export const DIFFICULTIES = ["Easy", "Medium", "Hard"] as const;
export const QUESTION_CATEGORIES = ["Aptitude", "Reasoning", "Technical", "HR", "Design"] as const;
export const ASSESSMENT_STATUSES = ["Active", "Draft", "Closed"] as const;
/** "ai": questions written by the configured AI provider. "bank": picked from the curated question bank. */
export const GENERATION_MODES = ["ai", "bank"] as const;

const str = (max: number) => z.string().trim().max(max);

/** Four distinct, non-empty options with exactly one correct answer (by index). */
export const mcqSchema = z
  .object({
    text: str(1000).min(10, "Write the question (min 10 characters)"),
    options: z.array(str(300).min(1, "Options can't be empty")).length(4, "Exactly four options"),
    answer: z.number().int().min(0).max(3),
    difficulty: z.enum(DIFFICULTIES),
    skill: str(60).optional(),
  })
  .refine((q) => new Set(q.options.map((o) => o.toLowerCase())).size === 4, { path: ["options"], message: "Options must be different" });

export const questionInputSchema = mcqSchema.innerType().extend({ category: z.enum(QUESTION_CATEGORIES) }).refine(
  (q) => new Set(q.options.map((o) => o.toLowerCase())).size === 4,
  { path: ["options"], message: "Options must be different" },
);
export type QuestionInputDTO = z.infer<typeof questionInputSchema>;

/** Editing a question inside an assessment (HR review of generated questions). */
export const questionEditSchema = mcqSchema;
export type QuestionEditDTO = z.infer<typeof questionEditSchema>;

export const challengeInputSchema = z.object({
  title: str(160).min(3, "Title is required"),
  difficulty: z.enum(DIFFICULTIES),
  languages: z.array(str(40).min(1)).min(1, "Pick at least one language").max(20),
  timeLimit: z.number().int().min(5).max(240),
  tags: z.array(str(40).min(1)).max(20),
  skills: z.array(str(60).min(1)).max(20),
  description: str(10_000).min(10, "Describe the problem"),
  starter: str(20_000),
  signals: z.array(str(80).min(1)).max(50),
  tests: z.array(z.object({ input: str(5000), expected: str(5000) })).max(50),
});
export const challengePatchSchema = challengeInputSchema.partial();
export type ChallengeInputDTO = z.infer<typeof challengeInputSchema>;

const assessmentBase = z.object({
  name: str(160).min(3, "Name is required"),
  jobId: str(40).min(1, "Select a job"),
  categories: z
    .array(z.enum(CATEGORIES))
    .min(1)
    .refine((c) => c.some((x) => x !== "Coding"), "Select at least one objective category")
    .refine((c) => new Set(c).size === c.length, "Duplicate category"),
  questionCount: z.number().int().min(1, "Between 1 and 65 questions").max(65, "Between 1 and 65 questions"),
  /** custom count per category; when omitted the job's counts (or an automatic split) are used */
  counts: countsSchema.optional(),
  duration: z.number().int().min(10, "10–180 minutes").max(180, "10–180 minutes"),
  passScore: z.number().int().min(1).max(100),
});

export const assessmentCreateSchema = assessmentBase.extend({ mode: z.enum(GENERATION_MODES).default("ai") });
export type AssessmentCreateDTO = z.infer<typeof assessmentCreateSchema>;

/** Name, duration and pass mark can change any time. Job, categories or count regenerate (Draft only). */
// The count may be below 10 when the question bank had fewer matching questions or HR removed some.
export const assessmentUpdateSchema = assessmentBase.extend({ questionCount: z.number().int().min(1).max(65), mode: z.enum(GENERATION_MODES).optional(), regenerate: z.boolean().default(false) });
export type AssessmentUpdateDTO = z.infer<typeof assessmentUpdateSchema>;

export const assessmentStatusSchema = z.object({
  status: z.enum(ASSESSMENT_STATUSES),
  /** Invitations/results still held in the browser (portal not migrated yet); can only make checks stricter. */
  externalUse: z.number().int().min(0).max(100_000).default(0),
});
