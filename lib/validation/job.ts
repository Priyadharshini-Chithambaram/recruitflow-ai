// Shared (client + server) validation for jobs. Mirrors the rules in components/job-form.tsx so
// the server rejects anything the form would have rejected.
import { z } from "zod";

export const JOB_STATUSES = ["Active", "Draft", "Closed", "Archived"] as const;
export const CATEGORIES = ["Aptitude", "Reasoning", "Technical", "Coding"] as const;

const str = (max: number) => z.string().trim().max(max);
const skill = z.string().trim().min(1).max(60);

export const stageCfgSchema = z.object({
  name: str(80).min(1),
  type: str(40).min(1),
  mandatory: z.boolean(),
  pass: z.number().int().min(0).max(100),
  desc: str(500).optional(),
});

export const jobInputSchema = z
  .object({
    title: str(120).min(3, "Enter a job title (min 3 characters)"),
    department: str(80).min(1),
    location: str(120).min(1, "Location is required"),
    minExp: z.number().int().min(0, "Cannot be negative").max(50),
    maxExp: z.number().int().min(0).max(50),
    vacancies: z.number().int().min(1, "At least 1 vacancy").max(1000),
    status: z.enum(JOB_STATUSES),
    type: str(40).min(1),
    salary: str(120),
    summary: str(5000).min(20, "Write a summary of at least 20 characters"),
    responsibilities: z.array(str(500).min(1)).max(50),
    education: str(300).min(1, "Education requirement is required"),
    skills: z.array(skill).min(2, "Select at least two required skills").max(40),
    optionalSkills: z.array(skill).max(40),
    assessmentCategories: z
      .array(z.enum(CATEGORIES))
      .min(1)
      .refine((c) => c.some((x) => x !== "Coding"), "Select at least one objective category (Aptitude, Reasoning or Technical)"),
    workflow: z.array(stageCfgSchema).min(1, "Add at least one workflow stage").max(20),
  })
  .refine((j) => j.maxExp >= j.minExp, { path: ["maxExp"], message: "Max must be ≥ min experience" });

export const jobPatchSchema = jobInputSchema.innerType().partial();
export const jobStatusSchema = z.object({ status: z.enum(JOB_STATUSES) });

export type JobInputDTO = z.infer<typeof jobInputSchema>;
