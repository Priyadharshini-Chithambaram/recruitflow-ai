import { DuplicateCandidateError, applicationActions, candidateActions, getState, type DuplicateMatch } from "@/lib/mock/store";
import { errorMessage } from "@/lib/api-client";
import { SCREENING_THRESHOLD, nowStamp, screenCandidate } from "@/lib/mock/logic";
import type { Application, Candidate, Job } from "@/lib/mock/types";
import {
  ExtractedResumeSchema,
  JobMatchResultSchema,
  type ExtractedResume,
  type JobMatchResult,
  type DuplicateRecord,
  type AuditCorrection,
  type StoredResumeFile,
  type QuickUploadJob,
} from "./types";
import { mockResumePresets } from "./mock-resumes";

// Extraction runs on the server with Claude (see lib/server/services/resume-extract.ts). Sample presets
// (mock-resumes.ts) remain only as clearly-labelled demo data.

async function extractOnServer(file: File): Promise<ExtractedResume> {
  const form = new FormData();
  form.append("file", file, file.name);
  const res = await fetch("/api/resumes/extract", { method: "POST", body: form, credentials: "same-origin", cache: "no-store" });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.error ?? `Extraction failed (${res.status})`);
  const parsed = ExtractedResumeSchema.safeParse(body?.data);
  if (!parsed.success) throw new Error("The server returned resume data in an unexpected format.");
  return parsed.data;
}

/** Map a stored screening result to the upload page's match card. */
export function toMatchResult(r: NonNullable<Application["screening"]>): JobMatchResult {
  return JobMatchResultSchema.parse({
    score: r.score,
    matchedSkills: r.matchedSkills,
    missingRequirements: r.missingSkills,
    evidenceSnippets: r.evidence.map((e) => ({ requirement: e.requirement, snippet: e.snippet, sourceSection: e.source, confidence: 0.9 })),
    eligibleForRound2: r.score >= r.threshold,
    round2Approved: r.score >= r.threshold,
    strengths: r.strengths,
    concerns: r.concerns,
    evaluatedAt: r.screenedAt,
  });
}

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB limit
const ALLOWED_EXTENSIONS = [".pdf", ".docx", ".doc"];
const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/msword",
  "application/octet-stream", // Fallback on some Windows systems
];

// HR corrections made during review in this session (also written to the candidate's notes).
const auditCorrectionStore: Record<string, AuditCorrection[]> = {};

// Upload receipts per selected File, so retries don't upload again.
const uploadedFiles = new WeakMap<File, StoredResumeFile>();

// Background quick-upload jobs (session-only queue)
const quickUploadQueue: QuickUploadJob[] = [];

const toCandidateLike = (e: ExtractedResume) => ({
  skills: e.skills,
  experience: e.experienceYears,
  resume: {
    summary: e.summary,
    workHistory: e.workHistory.map((w) => ({ company: w.company, role: w.role, duration: w.duration, highlights: w.highlights })),
    education: e.education.map((x) => ({ degree: x.degree, institution: x.institution, year: x.year })),
    certifications: e.certifications.map((c) => c.name),
    projects: e.projects.map((p) => ({ title: p.title, description: p.description, technologies: p.technologies, ...(p.link ? { link: p.link } : {}) })),
    aiExtracted: true,
  },
});

export const smartResumeService = {
  /**
   * Validate uploaded resume file format and size
   */
  validateFile(file: File | { name: string; size: number; type: string }): { valid: boolean; error?: string } {
    if (!file) return { valid: false, error: "Please select a resume file." };

    if (file.size > MAX_FILE_SIZE) {
      return {
        valid: false,
        error: `File size exceeds the 5 MB limit. (Current: ${(file.size / (1024 * 1024)).toFixed(1)} MB)`,
      };
    }

    const ext = file.name.substring(file.name.lastIndexOf(".")).toLowerCase();
    const isValidExt = ALLOWED_EXTENSIONS.includes(ext);
    const isValidMime = ALLOWED_MIME_TYPES.includes(file.type) || file.type === "";

    if (!isValidExt && !isValidMime) {
      return {
        valid: false,
        error: `Unsupported file format. Please upload a PDF or Word document (.pdf, .docx).`,
      };
    }

    return { valid: true };
  },

  /**
   * Upload the original resume to private S3-compatible storage (POST /api/resumes). Never throws:
   * on failure `receipt` is absent and `storageError` says why, so the caller can tell HR that the
   * candidate will be saved without the original file.
   */
  async storeResume(file: File | { name: string; size: number; type: string }): Promise<StoredResumeFile> {
    // A retried save reuses the earlier upload of the same File (the server is idempotent as well).
    if (typeof File !== "undefined" && file instanceof File) {
      const prev = uploadedFiles.get(file);
      if (prev?.receipt) return prev;
    }
    const base: StoredResumeFile = { id: "", name: file.name, size: file.size, type: file.type || "application/pdf", lastModified: Date.now(), uploadedAt: nowStamp() };
    if (!(typeof File !== "undefined" && file instanceof File)) return { ...base, storageError: "No file selected." };
    try {
      const form = new FormData();
      form.append("file", file, file.name);
      const res = await fetch("/api/resumes", { method: "POST", body: form, credentials: "same-origin", cache: "no-store" });
      const body = await res.json().catch(() => null);
      if (!res.ok || typeof body?.receipt !== "string") return { ...base, storageError: body?.error ?? `Upload failed (${res.status})` };
      const stored: StoredResumeFile = { ...base, id: body.receipt.slice(-12), name: body.name, size: body.size, uploadedAt: body.uploadedAt, receipt: body.receipt };
      uploadedFiles.set(file, stored);
      return stored;
    } catch (e) {
      return { ...base, storageError: errorMessage(e) };
    }
  },

  /**
   * Resume extraction runs on the server (POST /api/resumes/extract): the PDF goes to Claude directly,
   * DOCX text is extracted first; the output is schema-validated. Sample presets are demo data only.
   */
  async parseResume(
    file: File | StoredResumeFile | { name: string; size: number; type: string },
    presetId?: string,
    simulateFailure?: boolean
  ): Promise<{ success: boolean; data?: ExtractedResume; error?: string; dependencyNotice?: string }> {
    if (simulateFailure) {
      return { success: false, error: "Extraction failed (simulated). Please enter details manually." };
    }
    const preset = presetId ? mockResumePresets.find((p) => p.id === presetId) : undefined;
    if (preset) {
      const parsed = ExtractedResumeSchema.safeParse(preset.data);
      return parsed.success
        ? { success: true, data: parsed.data, dependencyNotice: "Sample resume (demo data) — not extracted from a real file." }
        : { success: false, error: "Sample data failed validation." };
    }
    if (!(typeof File !== "undefined" && file instanceof File)) {
      return { success: false, error: "Select the resume file from your computer to extract it." };
    }
    try {
      const data = await extractOnServer(file);
      return { success: true, data };
    } catch (e) {
      return { success: false, error: errorMessage(e) };
    }
  },

  /**
   * Duplicate detection runs on the server against PostgreSQL (normalised email, phone, LinkedIn,
   * exact name). Returns the strongest match, or null.
   */
  async checkDuplicateCandidate(extracted: ExtractedResume): Promise<DuplicateRecord | null> {
    const dups = await candidateActions.checkDuplicates({ email: extracted.email, phone: extracted.phone, linkedin: extracted.linkedin || null, name: extracted.fullName });
    return dups[0] ? toDuplicateRecord(dups[0]) : null;
  },

  /**
   * Simulated AI job matching — the same screening rules used everywhere else
   * (job's required skills, experience band, education; eligible at >= 70%).
   */
  calculateJobMatch(extracted: ExtractedResume, job: Job): JobMatchResult {
    const r = screenCandidate(toCandidateLike(extracted), job, nowStamp());
    return JobMatchResultSchema.parse({
      score: r.score,
      matchedSkills: r.matchedSkills,
      missingRequirements: r.missingSkills,
      evidenceSnippets: r.evidence.map((e) => ({ requirement: e.requirement, snippet: e.snippet, sourceSection: e.source, confidence: 0.9 })),
      eligibleForRound2: r.score >= SCREENING_THRESHOLD,
      round2Approved: r.score >= SCREENING_THRESHOLD,
      strengths: r.strengths,
      concerns: r.concerns,
      evaluatedAt: r.screenedAt,
    });
  },

  /**
   * Save candidate + job application to PostgreSQL. The application starts at "Applied" with no
   * match score; resume matching runs in a later increment. Throws DuplicateCandidateError on a
   * blocking duplicate (pass confirmNotDuplicate after HR review of a phone/LinkedIn match).
   */
  async saveCandidateAndApplication(
    extracted: ExtractedResume,
    jobId: string,
    corrections: AuditCorrection[] = [],
    verifiedByHr = true,
    fileInfo?: StoredResumeFile,
    opts: { confirmNotDuplicate?: boolean; manualEntry?: boolean } = {}
  ): Promise<Candidate> {
    const aiExtracted = Boolean(fileInfo) && !opts.manualEntry;
    const { candidate } = await candidateActions.add(
      {
        name: extracted.fullName,
        email: extracted.email,
        phone: extracted.phone,
        location: extracted.location,
        designation: extracted.currentTitle,
        experience: extracted.experienceYears,
        skills: extracted.skills,
        source: aiExtracted ? "Resume upload" : "Manual entry",
        linkedin: extracted.linkedin || undefined,
        verifiedByHr,
        resume: {
          ...toCandidateLike(extracted).resume,
          fileName: fileInfo?.name,
          uploadedAt: fileInfo?.uploadedAt,
          aiExtracted,
          confidenceScores: aiExtracted ? extracted.confidenceScores : undefined,
        },
      },
      jobId,
      { confirmNotDuplicate: opts.confirmNotDuplicate, resumeUpload: fileInfo?.receipt }
    );
    if (corrections.length) {
      auditCorrectionStore[candidate.id] = corrections;
      for (const c of corrections) await candidateActions.addNote(candidate.id, `AI field corrected · ${c.fieldLabel}: "${c.originalValue}" → "${c.correctedValue}"`);
    }
    return candidate;
  },

  /** Eligibility is automatic (≥ 70%). Kept for older callers; true when the candidate is in Assessment. */
  approveRound2(candidateId: string): boolean {
    const c = getState().candidates.find((x) => x.id === candidateId);
    return Boolean(c && c.stage === "Assessment");
  },

  async verifyQuickUploadCandidate(candidateId: string, corrections: AuditCorrection[] = []): Promise<boolean> {
    const r = await candidateActions.verify(candidateId);
    if (!r.ok) return false;
    if (corrections.length) auditCorrectionStore[candidateId] = [...(auditCorrectionStore[candidateId] ?? []), ...corrections];
    const qJob = quickUploadQueue.find((q) => q.candidateId === candidateId);
    if (qJob) qJob.verifiedByHr = true;
    return true;
  },

  getAuditCorrections(candidateId: string): AuditCorrection[] {
    return auditCorrectionStore[candidateId] || [];
  },

  getQuickUploadQueue(): QuickUploadJob[] {
    return quickUploadQueue;
  },

  createQuickUploadJob(jobId: string, file: File | { name: string; size: number; type: string }): QuickUploadJob {
    const id = `QU-${String(quickUploadQueue.length + 1).padStart(3, "0")}`;
    const newJob: QuickUploadJob = {
      id,
      jobId,
      fileName: file.name,
      fileSize: file.size,
      uploadedAt: nowStamp(),
      extractionStatus: "processing",
      matchingStatus: "pending",
      extractionProgress: 35,
      matchingProgress: 0,
      verifiedByHr: false,
    };
    quickUploadQueue.unshift(newJob);

    setTimeout(() => {
      newJob.extractionProgress = 85;
    }, 1200);

    setTimeout(async () => {
      let extracted: ExtractedResume;
      try {
        if (!(typeof File !== "undefined" && file instanceof File)) throw new Error("Select the resume file from your computer.");
        extracted = await extractOnServer(file);
      } catch (e) {
        newJob.extractionStatus = "failed";
        newJob.matchingStatus = "failed";
        newJob.errorMessage = errorMessage(e);
        return;
      }
      if (!extracted.fullName || !extracted.email) {
        newJob.extractionStatus = "failed";
        newJob.matchingStatus = "failed";
        newJob.errorMessage = "Name or email could not be extracted — use the standard upload to enter details manually.";
        return;
      }
      newJob.extractionProgress = 100;
      newJob.extractionStatus = "completed";
      newJob.matchingStatus = "processing";
      newJob.matchingProgress = 50;
      try {
        const stored = await this.storeResume(file);
        const cand = await this.saveCandidateAndApplication(extracted, jobId, [], false, stored);
        if (stored.storageError) newJob.errorMessage = `Saved without the original file: ${stored.storageError}`;
        newJob.candidateId = cand.id;
        newJob.candidateName = cand.name;
        const sc = await screenNewApplication(cand.id, jobId);
        if (sc.ok) {
          newJob.matchScore = sc.match.score;
          newJob.matchingStatus = "completed";
          newJob.matchingProgress = 100;
        } else {
          newJob.matchingStatus = "failed";
          newJob.errorMessage = `Saved, but screening failed: ${sc.error}`;
        }
      } catch (e) {
        newJob.matchingStatus = "failed";
        newJob.errorMessage =
          e instanceof DuplicateCandidateError
            ? `Duplicate of ${e.duplicates[0]?.name} (${e.duplicates[0]?.candidateId}) — open the standard upload to review it.`
            : e instanceof Error
              ? e.message
              : "Could not save the candidate.";
      }
    }, 2800);

    setTimeout(() => {
      if (newJob.matchingStatus === "processing") {
        newJob.matchingProgress = 100;
        newJob.matchingStatus = "completed";
      }
    }, 4000);

    return newJob;
  },

  retryQuickUploadJob(id: string) {
    const job = quickUploadQueue.find((q) => q.id === id);
    if (!job) return;
    job.extractionStatus = "failed";
    job.errorMessage = "Automatic retry is not available for this file — use the standard upload to review it manually.";
  },

  /** Interviewers may only open candidates they have an interview with. */
  canAccessCandidateData(role: string, candidateId: string, interviewerId?: string): boolean {
    if (role === "hr") return true;
    if (role === "interviewer" && interviewerId) return getState().interviews.some((i) => i.candidateId === candidateId && i.interviewerId === interviewerId);
    return false;
  },
};

/** Server duplicate match → the shape the existing duplicate dialogs render. */
/**
 * Run server-side resume screening for the application just created for (candidateId, jobId).
 * Returns the match result, or the server's honest error message.
 */
export async function screenNewApplication(candidateId: string, jobId: string): Promise<{ ok: true; match: JobMatchResult; stage: string } | { ok: false; error: string }> {
  const app = getState().applications.find((a) => a.candidateId === candidateId && a.jobId === jobId);
  if (!app) return { ok: false, error: "The new application wasn't found — open the profile and run screening there." };
  const r = await applicationActions.runScreening(app.id);
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, match: toMatchResult(r.value.screening), stage: r.value.application.stage };
}

export function toDuplicateRecord(d: DuplicateMatch): DuplicateRecord {
  return {
    candidateId: d.candidateId,
    name: d.name,
    email: d.email,
    phone: d.phone,
    existingJobTitle: d.existingJobTitle,
    existingStage: d.existingStage,
    matchType: d.matchType,
    similarity: d.similarity,
    blocking: d.blocking,
    applications: d.applications,
  };
}
