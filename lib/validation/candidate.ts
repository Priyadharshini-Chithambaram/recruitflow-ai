// Shared (client + server) validation, normalisation and workflow rules for candidates and
// applications. The server is the authority; the client uses the same rules for UX only.
import { z } from "zod";
import type { Stage } from "@/lib/mock/types";

/* ------------------------------ normalisation ------------------------------ */
export const normalizeEmail = (e: string) => e.trim().toLowerCase();
/** Digits only, last 10 — so "+91 98450 12345", "098450-12345" and "9845012345" all match. */
export const normalizePhone = (p: string) => p.replace(/\D/g, "").slice(-10);
/** "https://www.LinkedIn.com/in/Priya-S/?x" → "linkedin.com/in/priya-s"; null when not a profile URL. */
export function normalizeLinkedin(url?: string | null): string | null {
  const m = url?.match(/linkedin\.com\/in\/([A-Za-z0-9_-]+)/i);
  return m ? `linkedin.com/in/${m[1].toLowerCase()}` : null;
}

/* --------------------------------- schemas --------------------------------- */
export const SOURCES = ["LinkedIn", "Referral", "Careers page", "Job board", "Resume upload", "Manual entry"] as const;
export const STAGES = ["Applied", "Screening", "Assessment", "Technical", "HR Round", "Offer", "Hired", "Rejected"] as const;
export const STATUSES = ["New", "In Progress", "On Hold", "Selected", "Rejected"] as const;

const s = (max: number) => z.string().trim().max(max);

const resumeSchema = z
  .object({
    fileName: s(255).optional(),
    uploadedAt: s(40).optional(),
    summary: s(10000).default(""),
    workHistory: z.array(z.object({ company: s(200), role: s(200), duration: s(100), highlights: z.array(s(1000)).max(30) })).max(50).default([]),
    education: z.array(z.object({ degree: s(200), institution: s(200), year: s(20) })).max(20).default([]),
    certifications: z.array(s(200)).max(50).default([]),
    projects: z.array(z.object({ title: s(200), description: s(2000), technologies: z.array(s(60)).max(30).default([]), link: s(300).optional() })).max(30).optional(),
    aiExtracted: z.boolean().default(false),
    confidenceScores: z.record(z.number().min(0).max(1)).optional(),
  })
  .default({});

export const candidateInputSchema = z.object({
  name: s(120).min(2, "Full name is required"),
  email: s(254).email("Valid email required").transform(normalizeEmail),
  phone: s(40).refine((p) => normalizePhone(p).length >= 8, "Valid phone required"),
  location: s(120).default(""),
  designation: s(120).default(""),
  experience: z.number().min(0, "0 or more").max(60),
  skills: z.array(s(60).min(1)).min(1, "At least one skill").max(60),
  source: z.enum(SOURCES),
  linkedin: s(300).optional().nullable(),
  resume: resumeSchema,
  verifiedByHr: z.boolean().optional(),
});
export type CandidateInputDTO = z.infer<typeof candidateInputSchema>;

export const candidatePatchSchema = candidateInputSchema.omit({ source: true, resume: true }).partial().extend({ verifiedByHr: z.boolean().optional() });

export const createCandidateSchema = z.object({
  candidate: candidateInputSchema,
  jobId: s(40).min(1, "Select a job"),
  /** HR reviewed a phone/LinkedIn match and confirmed it is a different person. Never bypasses an email match. */
  confirmNotDuplicate: z.boolean().optional(),
  /** Signed receipt from POST /api/resumes; links the privately stored original file. */
  resumeUpload: s(4000).optional(),
});

export const duplicateCheckSchema = z.object({
  email: s(254).optional(),
  phone: s(40).optional(),
  linkedin: s(300).optional().nullable(),
  name: s(120).optional(),
  excludeId: s(40).optional(),
});

export const noteSchema = z.object({ text: s(4000).min(1, "Note cannot be empty") });

export const createApplicationSchema = z.object({ candidateId: s(40).min(1), jobId: s(40).min(1) });

export const listQuerySchema = z.object({
  q: s(100).default(""),
  jobId: s(40).default(""),
  stage: z.enum(STAGES).or(z.literal("")).default(""),
  source: z.enum(SOURCES).or(z.literal("")).default(""),
  sort: z.enum(["match", "new", "exp", "az"]).default("match"),
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(12),
});

/* ------------------------------ workflow rules ------------------------------ */
/**
 * Targets HR may choose for a manual stage change. Offer and Hired are reachable only through
 * the final-decision and offer flows. Every manual change needs a written reason.
 */
export const MANUAL_TARGETS: Stage[] = ["Applied", "Screening", "Assessment", "Technical", "HR Round", "Rejected"];
export const MIN_REASON = 5;

export function manualMoveError(from: Stage, to: Stage, reason: string): string | null {
  if (from === to) return `The application is already in ${to}.`;
  if (from === "Hired") return "Hired applications are final and cannot be moved.";
  if (!MANUAL_TARGETS.includes(to)) return `${to} can only be reached through the ${to === "Offer" ? "final decision" : "offer"} flow.`;
  if (reason.trim().length < MIN_REASON) return `Give a reason (at least ${MIN_REASON} characters) — it is stored in the application history.`;
  return null;
}

export const stageChangeSchema = z.object({ stage: z.enum(STAGES), reason: s(1000) });

/**
 * Transitions produced by modules that still run in the browser (assessment portal, interview
 * feedback, final decision, offers). They reach the server through the workflow-sync endpoint and
 * are accepted only if they match one of these edges.
 */
export const SYNC_EDGES: { from: Stage; to: Stage; roles: ("hr" | "interviewer")[] }[] = [
  { from: "Assessment", to: "Technical", roles: ["hr"] },
  { from: "Assessment", to: "Rejected", roles: ["hr"] },
  { from: "Technical", to: "HR Round", roles: ["hr", "interviewer"] },
  { from: "Technical", to: "Offer", roles: ["hr"] },
  { from: "Technical", to: "Rejected", roles: ["hr"] },
  { from: "HR Round", to: "Offer", roles: ["hr"] },
  { from: "HR Round", to: "Rejected", roles: ["hr"] },
  { from: "Offer", to: "Hired", roles: ["hr"] },
  { from: "Offer", to: "Rejected", roles: ["hr"] },
];

const json = z.record(z.unknown());
export const workflowSyncSchema = z.object({
  expected: z.object({ stage: z.enum(STAGES), status: z.enum(STATUSES) }),
  patch: z
    .object({
      stage: z.enum(STAGES).optional(),
      status: z.enum(STATUSES).optional(),
      rejectionReason: s(1000).nullable().optional(),
      hrEvaluation: json.nullable().optional(),
      decision: json.nullable().optional(),
    })
    .strict(),
  history: z.array(z.object({ stage: z.enum(STAGES), note: s(1000).min(1), actor: s(120).min(1) })).max(10),
});
export type WorkflowSyncDTO = z.infer<typeof workflowSyncSchema>;
