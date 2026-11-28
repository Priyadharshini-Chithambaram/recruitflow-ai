import { z } from "zod";

export const WorkExperienceSchema = z.object({
  id: z.string(),
  company: z.string().min(1, "Company name is required"),
  role: z.string().min(1, "Role title is required"),
  duration: z.string().min(1, "Duration is required"),
  location: z.string().optional(),
  highlights: z.array(z.string()).default([]),
});

export const EducationSchema = z.object({
  id: z.string(),
  degree: z.string().min(1, "Degree is required"),
  institution: z.string().min(1, "Institution is required"),
  year: z.string().min(1, "Year is required"),
  grade: z.string().optional(),
});

export const CertificationSchema = z.object({
  id: z.string(),
  name: z.string().min(1, "Certification name is required"),
  issuer: z.string().min(1, "Issuer is required"),
  year: z.string().optional(),
});

export const ProjectSchema = z.object({
  id: z.string(),
  title: z.string().min(1, "Project title is required"),
  description: z.string().min(1, "Project description is required"),
  technologies: z.array(z.string()).default([]),
  link: z.string().optional(),
});

export const ExtractedResumeSchema = z.object({
  fullName: z.string().default(""),
  email: z.string().default(""),
  phone: z.string().default(""),
  location: z.string().default(""),
  currentTitle: z.string().default(""),
  experienceYears: z.number().default(0),
  summary: z.string().default(""),
  skills: z.array(z.string()).default([]),
  workHistory: z.array(WorkExperienceSchema).default([]),
  education: z.array(EducationSchema).default([]),
  certifications: z.array(CertificationSchema).default([]),
  projects: z.array(ProjectSchema).default([]),
  linkedin: z.string().default(""),
  portfolio: z.string().default(""),
  confidenceScores: z.record(z.string(), z.number()).default({}),
  flags: z.array(z.string()).default([]),
});

export type ExtractedResume = z.infer<typeof ExtractedResumeSchema>;
export type WorkExperience = z.infer<typeof WorkExperienceSchema>;
export type Education = z.infer<typeof EducationSchema>;
export type Certification = z.infer<typeof CertificationSchema>;
export type Project = z.infer<typeof ProjectSchema>;

export interface EvidenceSnippet {
  requirement: string;
  snippet: string;
  sourceSection: string;
  confidence: number;
}

export const JobMatchResultSchema = z.object({
  score: z.number().min(0).max(100),
  matchedSkills: z.array(z.string()),
  missingRequirements: z.array(z.string()),
  evidenceSnippets: z.array(
    z.object({
      requirement: z.string(),
      snippet: z.string(),
      sourceSection: z.string(),
      confidence: z.number(),
    })
  ),
  eligibleForRound2: z.boolean(),
  round2Approved: z.boolean(),
  strengths: z.array(z.string()),
  concerns: z.array(z.string()),
  evaluatedAt: z.string(),
});

export type JobMatchResult = z.infer<typeof JobMatchResultSchema>;

export interface AuditCorrection {
  id: string;
  field: string;
  fieldLabel: string;
  originalValue: string;
  correctedValue: string;
  correctedBy: string;
  correctedAt: string;
}

export interface DuplicateRecord {
  candidateId: string;
  name: string;
  email: string;
  phone: string;
  existingJobTitle: string;
  existingStage: string;
  matchType: "exact_email" | "exact_phone" | "linkedin" | "similar_name";
  similarity: number;
  /** "always": same email, can never be saved as a new person. "unless_confirmed": phone/LinkedIn
   *  match, HR may confirm it's a different person. "never": name-only, informational. */
  blocking?: "always" | "unless_confirmed" | "never";
  applications?: { id: string; jobId: string; jobTitle: string; stage: string }[];
}

export type ExtractionStatus = "pending" | "processing" | "completed" | "failed";
export type MatchingStatus = "pending" | "processing" | "completed" | "failed";

export interface StoredResumeFile {
  id: string;
  name: string;
  size: number;
  type: string;
  lastModified: number;
  uploadedAt: string;
  /** Signed upload receipt from the server; present only when the file is in private storage. */
  receipt?: string;
  /** Why the file couldn't be stored (the candidate can still be saved without it). */
  storageError?: string;
  extractedTextPreview?: string;
}

export interface QuickUploadJob {
  id: string;
  candidateId?: string;
  jobId: string;
  fileName: string;
  fileSize: number;
  uploadedAt: string;
  extractionStatus: ExtractionStatus;
  matchingStatus: MatchingStatus;
  extractionProgress: number; // 0 to 100
  matchingProgress: number; // 0 to 100
  errorMessage?: string;
  candidateName?: string;
  matchScore?: number;
  verifiedByHr: boolean;
}
