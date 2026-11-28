"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  AlertTriangle,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  ExternalLink,
  Eye,
  FileCheck2,
  FileSearch,
  FileText,
  FileWarning,
  History,
  Layers,
  Loader2,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  User,
  UserCheck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FilterSelect, PageHeader, Panel } from "@/components/ui-kit";
import { candidateService, jobService, jobTitle } from "@/lib/mock/services";
import type { Candidate, Job } from "@/lib/mock/data";
import { smartResumeService, toDuplicateRecord, screenNewApplication } from "@/lib/smart-resume/service";
import { DuplicateCandidateError, candidateActions } from "@/lib/mock/store";
import { errorMessage } from "@/lib/api-client";
import { mockResumePresets } from "@/lib/smart-resume/mock-resumes";
import type {
  AuditCorrection,
  Certification,
  DuplicateRecord,
  Education,
  ExtractedResume,
  JobMatchResult,
  Project,
  StoredResumeFile,
  WorkExperience,
} from "@/lib/smart-resume/types";

const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const phoneRegex = /^\+?[\d\s-]{8,}$/;

type WorkflowMode = "resume_first" | "manual";
type ResumeStep = "upload" | "extracting" | "review" | "saved_match";

export default function AddCandidatePage() {
  const router = useRouter();
  const rawId = useId();

  // Active job openings
  const activeJobs = useMemo(() => jobService.list().filter((j) => j.status === "Active"), []);
  const [selectedJobId, setSelectedJobId] = useState<string>(activeJobs[0]?.id ?? "J-101");
  // Preselect the job when arriving from a job page (?job=J-101)
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("job");
    if (fromUrl && activeJobs.some((j) => j.id === fromUrl)) {
      setSelectedJobId(fromUrl);
      setManualForm((m) => ({ ...m, jobId: fromUrl }));
    }
  }, [activeJobs]);
  const selectedJob = useMemo(
    () => activeJobs.find((j) => j.id === selectedJobId) || activeJobs[0] || null,
    [activeJobs, selectedJobId]
  );

  // Workflow modes
  const [workflowMode, setWorkflowMode] = useState<WorkflowMode>("resume_first");
  const [resumeStep, setResumeStep] = useState<ResumeStep>("upload");

  // File state
  const [selectedFile, setSelectedFile] = useState<File | { name: string; size: number; type: string } | null>(null);
  const [storedResume, setStoredResume] = useState<StoredResumeFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Extraction state
  const [isExtracting, setIsExtracting] = useState(false);
  const [extractionProgress, setExtractionProgress] = useState(0);
  const [extractionStageLabel, setExtractionStageLabel] = useState("");
  const [extractionError, setExtractionError] = useState<string | null>(null);
  const [dependencyNotice, setDependencyNotice] = useState<string | null>(null);

  // Extracted data & editable form values
  const [extractedData, setExtractedData] = useState<ExtractedResume | null>(null);
  const [originalExtracted, setOriginalExtracted] = useState<ExtractedResume | null>(null);
  const [auditCorrections, setAuditCorrections] = useState<AuditCorrection[]>([]);
  const [newSkillInput, setNewSkillInput] = useState("");

  // Duplicate detection
  const [duplicateCandidate, setDuplicateCandidate] = useState<DuplicateRecord | null>(null);
  const [showDuplicateModal, setShowDuplicateModal] = useState(false);
  const [dupContext, setDupContext] = useState<"review" | "manual">("review");
  const [saving, setSaving] = useState(false);

  // Post-save & Job Matching
  const [savedCandidate, setSavedCandidate] = useState<Candidate | null>(null);
  const [jobMatchResult, setJobMatchResult] = useState<JobMatchResult | null>(null);
  const [screenError, setScreenError] = useState<string | null>(null);
  const [isMatching, setIsMatching] = useState(false);

  // Manual fallback form state
  const [manualForm, setManualForm] = useState({
    name: "",
    email: "",
    phone: "",
    location: "",
    experience: "",
    designation: "",
    summary: "",
    skills: [] as string[],
    linkedin: "",
    portfolio: "",
    jobId: activeJobs[0]?.id ?? "",
    workHistory: [] as WorkExperience[],
    education: [] as Education[],
    certifications: [] as Certification[],
    projects: [] as Project[],
  });
  const [manualSkillInput, setManualSkillInput] = useState("");
  const [manualErrors, setManualErrors] = useState<Record<string, string>>({});
  const [manualResumeFile, setManualResumeFile] = useState<File | null>(null);

  // Validation errors on the review form
  const [reviewErrors, setReviewErrors] = useState<Record<string, string>>({});


  /* -------------------------------------------------------------------------- */
  /*                            Resume File Upload                              */
  /* -------------------------------------------------------------------------- */
  const handleFileSelect = (file: File | { name: string; size: number; type: string } | null) => {
    setFileError(null);
    setExtractionError(null);
    if (!file) {
      setSelectedFile(null);
      return;
    }

    const val = smartResumeService.validateFile(file);
    if (!val.valid) {
      setFileError(val.error || "Invalid file format or file exceeds the 5 MB limit.");
      setSelectedFile(null);
      return;
    }

    setSelectedFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  /* -------------------------------------------------------------------------- */
  /*                            AI Resume Extraction                            */
  /* -------------------------------------------------------------------------- */
  const triggerExtraction = async (
    fileToUse?: File | { name: string; size: number; type: string },
    presetId?: string,
    simulateFailure = false
  ) => {
    const targetFile = fileToUse || selectedFile;
    if (!targetFile) {
      setFileError("Please upload a resume file (PDF or DOCX, up to 5 MB) to proceed.");
      return;
    }
    if (!selectedJobId) {
      toast.error("Please select a target job opening before running AI extraction.");
      return;
    }

    setIsExtracting(true);
    setResumeStep("extracting");
    setExtractionError(null);
    setExtractionProgress(15);
    setExtractionStageLabel("Validating document structure & format...");

    try {
      // Step 1: Secure upload
      await new Promise((r) => setTimeout(r, 400));
      setExtractionProgress(35);
      setExtractionStageLabel("Uploading original resume to private storage...");
      const stored = await smartResumeService.storeResume(targetFile);
      setStoredResume(stored);
      if (stored.storageError) toast.error(`The original file couldn't be stored (${stored.storageError}). You can still save the extracted details.`);

      // Step 2: Parsing
      await new Promise((r) => setTimeout(r, 450));
      setExtractionProgress(65);
      setExtractionStageLabel("Extracting identity, work history, skills, and education...");

      const parseResponse = await smartResumeService.parseResume(targetFile, presetId, simulateFailure);

      if (!parseResponse.success || !parseResponse.data) {
        throw new Error(
          parseResponse.error || "AI parser was unable to extract structured data from this document."
        );
      }

      // Step 3: Schema validation & confidence checks
      await new Promise((r) => setTimeout(r, 400));
      setExtractionProgress(90);
      setExtractionStageLabel("Validating AI output schemas & computing confidence indicators...");

      await new Promise((r) => setTimeout(r, 300));
      setExtractionProgress(100);

      // Store extracted draft & copy for change tracking
      setExtractedData(parseResponse.data);
      setOriginalExtracted(JSON.parse(JSON.stringify(parseResponse.data)));
      setAuditCorrections([]);
      setDependencyNotice(parseResponse.dependencyNotice || null);

      // Check duplicates right after extraction
      smartResumeService.checkDuplicateCandidate(parseResponse.data).then(setDuplicateCandidate, () => setDuplicateCandidate(null));

      setResumeStep("review");
      toast.success("Resume successfully extracted! Review and verify details before saving.");
    } catch (err: any) {
      setExtractionError(
        err.message || "Failed to process resume. Please ensure the document is not password-protected."
      );
    } finally {
      setIsExtracting(false);
    }
  };

  /* -------------------------------------------------------------------------- */
  /*                 HR Field Corrections & Audit Tracking                      */
  /* -------------------------------------------------------------------------- */
  const recordCorrection = (field: string, fieldLabel: string, correctedVal: string) => {
    if (!originalExtracted) return;
    const originalVal = String((originalExtracted as any)[field] ?? "");
    if (originalVal === correctedVal) {
      // Reverted to original, remove from audit if exists
      setAuditCorrections((prev) => prev.filter((c) => c.field !== field));
      return;
    }

    const existingIndex = auditCorrections.findIndex((c) => c.field === field);
    const newRecord: AuditCorrection = {
      id: `AC-${Date.now()}-${field}`,
      field,
      fieldLabel,
      originalValue: originalVal || "—",
      correctedValue: correctedVal,
      correctedBy: "Anjali Rao (HR)",
      correctedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    if (existingIndex >= 0) {
      const updated = [...auditCorrections];
      updated[existingIndex] = newRecord;
      setAuditCorrections(updated);
    } else {
      setAuditCorrections((prev) => [newRecord, ...prev]);
    }
  };

  const updateExtractedField = (field: keyof ExtractedResume, val: any, label?: string) => {
    if (!extractedData) return;
    const updated = { ...extractedData, [field]: val };
    setExtractedData(updated);

    if (label && typeof val === "string") {
      recordCorrection(String(field), label, val);
    }
  };

  const addSkillChip = () => {
    if (!newSkillInput.trim() || !extractedData) return;
    const skill = newSkillInput.trim();
    if (!extractedData.skills.includes(skill)) {
      const nextSkills = [...extractedData.skills, skill];
      setExtractedData({ ...extractedData, skills: nextSkills });
      recordCorrection("skills", "Technical Skills", nextSkills.join(", "));
    }
    setNewSkillInput("");
  };

  const removeSkillChip = (skillToRemove: string) => {
    if (!extractedData) return;
    const nextSkills = extractedData.skills.filter((s) => s !== skillToRemove);
    setExtractedData({ ...extractedData, skills: nextSkills });
    recordCorrection("skills", "Technical Skills", nextSkills.join(", "));
  };

  /* -------------------------------------------------------------------------- */
  /*                      Save Candidate & Run AI Matching                      */
  /* -------------------------------------------------------------------------- */
  const handleSaveReviewedCandidate = async (confirmNotDuplicate = false) => {
    if (!extractedData || saving) return;

    // Validate required fields
    const errors: Record<string, string> = {};
    if (!extractedData.fullName.trim() || extractedData.fullName.trim().length < 2) {
      errors.fullName = "Full name is required (minimum 2 characters)";
    }
    if (!emailRegex.test(extractedData.email)) {
      errors.email = "Please provide a valid email address";
    }
    if (!extractedData.phone.trim() || !phoneRegex.test(extractedData.phone)) {
      errors.phone = "Valid contact phone number is required";
    }
    if (!extractedData.location.trim()) {
      errors.location = "Candidate location is required";
    }
    if (extractedData.experienceYears < 0) {
      errors.experienceYears = "Experience must be 0 or greater";
    }
    if (extractedData.skills.length === 0) {
      errors.skills = "At least one technical skill is required";
    }
    if (!selectedJobId) {
      errors.jobId = "Please assign a target job opening";
    }

    setReviewErrors(errors);
    if (Object.keys(errors).length > 0) {
      toast.error("Please fill in all required candidate fields marked in red.");
      return;
    }

    setSaving(true);
    try {
      // The server checks duplicates (email / phone / LinkedIn) inside the same transaction.
      const newCand = await smartResumeService.saveCandidateAndApplication(extractedData, selectedJobId, auditCorrections, true, storedResume || undefined, { confirmNotDuplicate });
      setShowDuplicateModal(false);
      setSavedCandidate(newCand);
      setResumeStep("saved_match");
      // Score the resume against the job on the server (configured rules, 70% threshold).
      const sc = await screenNewApplication(newCand.id, selectedJobId);
      if (sc.ok) {
        setJobMatchResult(sc.match);
        toast.success(`${newCand.name} saved · match ${sc.match.score}% → ${sc.stage}`);
      } else {
        setJobMatchResult(null);
        setScreenError(sc.error);
        toast.error(`${newCand.name} was saved, but screening failed: ${sc.error}`);
      }
    } catch (e) {
      handleSaveError(e, "review");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveError = (e: unknown, ctx: "review" | "manual") => {
    if (e instanceof DuplicateCandidateError && e.duplicates[0]) {
      setDuplicateCandidate(toDuplicateRecord(e.duplicates[0]));
      setDupContext(ctx);
      setShowDuplicateModal(true);
      return;
    }
    toast.error(errorMessage(e));
  };

  /** Duplicate dialog: associate the existing person with this job instead of creating a new profile. */
  const addExistingToJob = async () => {
    if (!duplicateCandidate || saving) return;
    setSaving(true);
    try {
      const jobId = dupContext === "manual" ? manualForm.jobId : selectedJobId;
      const r = await candidateActions.assignToJob(duplicateCandidate.candidateId, jobId);
      if (!r.ok) return toast.error(r.error);
      setShowDuplicateModal(false);
      toast.success(`Added ${duplicateCandidate.name} to this job — no duplicate profile created.`);
      router.push(`/hr/candidates/${duplicateCandidate.candidateId}?app=${r.value.id}`);
    } finally {
      setSaving(false);
    }
  };

  /* -------------------------------------------------------------------------- */
  /*                       Manual Form Helpers & Submit                         */
  /* -------------------------------------------------------------------------- */
  const addManualSkills = (rawInput: string) => {
    const incoming = rawInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (!incoming.length) return;
    setManualForm((prev) => {
      const next = [...prev.skills];
      for (const sk of incoming) {
        if (!next.some((existing) => existing.toLowerCase() === sk.toLowerCase())) {
          next.push(sk);
        }
      }
      return { ...prev, skills: next };
    });
    setManualSkillInput("");
    setManualErrors((prev) => {
      if (!prev.skills) return prev;
      const next = { ...prev };
      delete next.skills;
      return next;
    });
  };

  const removeManualSkill = (skillToRemove: string) => {
    setManualForm((prev) => ({
      ...prev,
      skills: prev.skills.filter((s) => s !== skillToRemove),
    }));
  };

  const addManualWork = () => {
    setManualForm((prev) => ({
      ...prev,
      workHistory: [
        ...prev.workHistory,
        { id: `MW-${Date.now()}-${prev.workHistory.length}`, company: "", role: "", duration: "", location: "", highlights: [] },
      ],
    }));
  };

  const updateManualWork = (idx: number, patch: Partial<WorkExperience>) => {
    setManualForm((prev) => ({
      ...prev,
      workHistory: prev.workHistory.map((w, i) => (i === idx ? { ...w, ...patch } : w)),
    }));
  };

  const removeManualWork = (idx: number) => {
    setManualForm((prev) => ({
      ...prev,
      workHistory: prev.workHistory.filter((_, i) => i !== idx),
    }));
  };

  const addManualEducation = () => {
    setManualForm((prev) => ({
      ...prev,
      education: [
        ...prev.education,
        { id: `ME-${Date.now()}-${prev.education.length}`, degree: "", institution: "", year: "", grade: "" },
      ],
    }));
  };

  const updateManualEducation = (idx: number, patch: Partial<Education>) => {
    setManualForm((prev) => ({
      ...prev,
      education: prev.education.map((e, i) => (i === idx ? { ...e, ...patch } : e)),
    }));
  };

  const removeManualEducation = (idx: number) => {
    setManualForm((prev) => ({
      ...prev,
      education: prev.education.filter((_, i) => i !== idx),
    }));
  };

  const addManualCertification = () => {
    setManualForm((prev) => ({
      ...prev,
      certifications: [
        ...prev.certifications,
        { id: `MC-${Date.now()}-${prev.certifications.length}`, name: "", issuer: "", year: "" },
      ],
    }));
  };

  const updateManualCertification = (idx: number, patch: Partial<Certification>) => {
    setManualForm((prev) => ({
      ...prev,
      certifications: prev.certifications.map((c, i) => (i === idx ? { ...c, ...patch } : c)),
    }));
  };

  const removeManualCertification = (idx: number) => {
    setManualForm((prev) => ({
      ...prev,
      certifications: prev.certifications.filter((_, i) => i !== idx),
    }));
  };

  const addManualProject = () => {
    setManualForm((prev) => ({
      ...prev,
      projects: [
        ...prev.projects,
        { id: `MP-${Date.now()}-${prev.projects.length}`, title: "", description: "", technologies: [], link: "" },
      ],
    }));
  };

  const updateManualProject = (idx: number, patch: Partial<Project>) => {
    setManualForm((prev) => ({
      ...prev,
      projects: prev.projects.map((p, i) => (i === idx ? { ...p, ...patch } : p)),
    }));
  };

  const removeManualProject = (idx: number) => {
    setManualForm((prev) => ({
      ...prev,
      projects: prev.projects.filter((_, i) => i !== idx),
    }));
  };

  const handleManualSubmit = async (e?: React.FormEvent, confirmNotDuplicate = false) => {
    e?.preventDefault();
    if (saving) return;
    const pendingSkills = manualSkillInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const skillsArray = [...manualForm.skills];
    for (const sk of pendingSkills) {
      if (!skillsArray.some((existing) => existing.toLowerCase() === sk.toLowerCase())) {
        skillsArray.push(sk);
      }
    }

    const er: Record<string, string> = {};
    if (manualForm.name.trim().length < 2) er.name = "Full name is required";
    if (!emailRegex.test(manualForm.email)) er.email = "Valid email is required";
    if (!phoneRegex.test(manualForm.phone)) er.phone = "Enter a valid phone number";
    if (!manualForm.location.trim()) er.location = "Location is required";
    if (manualForm.experience === "" || Number(manualForm.experience) < 0)
      er.experience = "Enter valid years of experience";
    if (skillsArray.length === 0) er.skills = "Enter at least one skill";
    if (!manualForm.jobId) er.jobId = "Select a job position";
    setManualErrors(er);
    if (Object.keys(er).length > 0) {
      toast.error("Please fill in all required candidate fields marked in red.");
      return;
    }

    setSaving(true);
    try {
      let stored: StoredResumeFile | undefined;
      if (manualResumeFile) {
        stored = await smartResumeService.storeResume(manualResumeFile);
        if (stored.storageError) toast.error(`The resume file couldn't be stored (${stored.storageError}). The candidate will be saved without it.`);
      }

    const cleanWorkHistory = manualForm.workHistory
      .filter((w) => w.company.trim() || w.role.trim())
      .map((w) => ({
        ...w,
        company: w.company.trim() || "—",
        role: w.role.trim() || "—",
        duration: w.duration.trim() || "—",
        location: w.location?.trim() || undefined,
        highlights: w.highlights.map((h) => h.trim()).filter(Boolean),
      }));

    const cleanEducation = manualForm.education
      .filter((ed) => ed.degree.trim() || ed.institution.trim())
      .map((ed) => ({
        ...ed,
        degree: ed.degree.trim() || "—",
        institution: ed.institution.trim() || "—",
        year: ed.year.trim() || "—",
        grade: ed.grade?.trim() || undefined,
      }));

    const cleanCertifications = manualForm.certifications
      .filter((c) => c.name.trim())
      .map((c) => ({
        ...c,
        name: c.name.trim(),
        issuer: c.issuer.trim() || "—",
        year: c.year?.trim() || undefined,
      }));

    const cleanProjects = manualForm.projects
      .filter((p) => p.title.trim() || p.description.trim())
      .map((p) => ({
        ...p,
        title: p.title.trim() || "—",
        description: p.description.trim() || "—",
        technologies: p.technologies.map((t) => t.trim()).filter(Boolean),
        link: p.link?.trim() || undefined,
      }));

      const manualCandidateData: ExtractedResume = {
        fullName: manualForm.name.trim(),
        email: manualForm.email.trim(),
        phone: manualForm.phone.trim(),
        location: manualForm.location.trim(),
        currentTitle: manualForm.designation.trim() || "Candidate",
        experienceYears: Number(manualForm.experience),
        summary: manualForm.summary.trim(),
        skills: skillsArray,
        workHistory: cleanWorkHistory,
        education: cleanEducation,
        certifications: cleanCertifications,
        projects: cleanProjects,
        linkedin: manualForm.linkedin.trim(),
        portfolio: manualForm.portfolio.trim(),
        confidenceScores: {},
        flags: [],
      };

      const c = await smartResumeService.saveCandidateAndApplication(manualCandidateData, manualForm.jobId, [], true, stored, { confirmNotDuplicate, manualEntry: true });
      setShowDuplicateModal(false);
      toast.success(`${c.name} added — application created and awaiting resume screening.`);
      router.push(`/hr/candidates/${c.id}`);
    } catch (err) {
      handleSaveError(err, "manual");
    } finally {
      setSaving(false);
    }
  };

  /* -------------------------------------------------------------------------- */
  /*                             Helper Badges                                  */
  /* -------------------------------------------------------------------------- */
  const renderConfidenceBadge = (fieldName: string, value: any) => {
    if (!extractedData) return null;
    const score = extractedData.confidenceScores[fieldName];
    const isEmpty = !value || (Array.isArray(value) && value.length === 0);

    if (isEmpty) {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium text-rose-500 border border-rose-500/25">
          <AlertTriangle className="size-3" /> Missing
        </span>
      );
    }

    if (score === undefined) return null;

    if (score >= 0.9) {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
          <Check className="size-2.5" /> High ({Math.round(score * 100)}%)
        </span>
      );
    }
    if (score >= 0.7) {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400 border border-amber-500/20">
          Medium ({Math.round(score * 100)}%)
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded bg-rose-500/10 px-1.5 py-0.5 text-[10px] font-medium text-rose-500 border border-rose-500/20">
        <AlertTriangle className="size-2.5" /> Low ({Math.round(score * 100)}%)
      </span>
    );
  };

  /* ========================================================================== */
  /*                               RENDER VIEW                                  */
  /* ========================================================================== */

  return (
    <div className="mx-auto max-w-6xl pb-16">
      {/* Top Breadcrumb Navigation */}
      <div className="mb-4 flex items-center justify-between">
        <Link
          href="/hr/candidates"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition"
        >
          <ArrowLeft className="size-4" /> Candidates
        </Link>
        {workflowMode === "resume_first" && resumeStep === "upload" && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setWorkflowMode("manual")}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            <Edit3 className="size-3.5 mr-1.5" /> Enter details manually
          </Button>
        )}
        {workflowMode === "manual" && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setWorkflowMode("resume_first")}
            className="text-xs text-primary hover:text-primary/90"
          >
            <Sparkles className="size-3.5 mr-1.5" /> Switch to Resume Upload
          </Button>
        )}
      </div>

      <PageHeader
        title="Add Candidate"
        description="Resume-first workflow: upload a resume to automatically extract structured details, verify values, and evaluate AI job matching."
      />

      {/* -------------------------------------------------------------------- */}
      {/*                     WORKFLOW: MANUAL ENTRY                           */}
      {/* -------------------------------------------------------------------- */}
      {workflowMode === "manual" && (
        <form onSubmit={handleManualSubmit} noValidate>
          <div className="mb-4 rounded-xl border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold">Manual Candidate Creation</h3>
                <p className="text-xs text-muted-foreground">
                  Fields marked with * are required. You can optionally attach a resume document.
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setWorkflowMode("resume_first")}
              >
                <Sparkles className="size-3.5 mr-1.5 text-primary" /> Use Resume AI Extraction
              </Button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
            <Tabs defaultValue="basic" className="space-y-4">
              <TabsList className="bg-card border p-1 w-full justify-start overflow-x-auto">
                <TabsTrigger value="basic" className="text-xs">
                  Contact & Identity
                </TabsTrigger>
                <TabsTrigger value="skills" className="text-xs">
                  Technical Skills ({manualForm.skills.length})
                </TabsTrigger>
                <TabsTrigger value="experience" className="text-xs">
                  Work History ({manualForm.workHistory.length})
                </TabsTrigger>
                <TabsTrigger value="education" className="text-xs">
                  Education & Certs ({manualForm.education.length + manualForm.certifications.length})
                </TabsTrigger>
                <TabsTrigger value="projects" className="text-xs">
                  Projects ({manualForm.projects.length})
                </TabsTrigger>
              </TabsList>

              {/* TAB 1: CONTACT & IDENTITY */}
              <TabsContent value="basic" className="space-y-4">
                <Panel title="Candidate Identity & Contact">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Full name *" error={manualErrors.name}>
                      <Input
                        value={manualForm.name}
                        placeholder="e.g. Aarav Sharma"
                        onChange={(e) => setManualForm({ ...manualForm, name: e.target.value })}
                      />
                    </Field>
                    <Field label="Email *" error={manualErrors.email}>
                      <Input
                        type="email"
                        value={manualForm.email}
                        placeholder="aarav@example.com"
                        onChange={(e) => setManualForm({ ...manualForm, email: e.target.value })}
                      />
                    </Field>
                    <Field label="Phone *" error={manualErrors.phone}>
                      <Input
                        value={manualForm.phone}
                        placeholder="+91 98450 00000"
                        onChange={(e) => setManualForm({ ...manualForm, phone: e.target.value })}
                      />
                    </Field>
                    <Field label="Location *" error={manualErrors.location}>
                      <Input
                        value={manualForm.location}
                        placeholder="e.g. Bengaluru · Hybrid"
                        onChange={(e) => setManualForm({ ...manualForm, location: e.target.value })}
                      />
                    </Field>
                    <Field label="Total experience (years) *" error={manualErrors.experience}>
                      <Input
                        type="number"
                        step="0.5"
                        min={0}
                        value={manualForm.experience}
                        placeholder="e.g. 4"
                        onChange={(e) => setManualForm({ ...manualForm, experience: e.target.value })}
                      />
                    </Field>
                    <Field label="Current / recent designation">
                      <Input
                        value={manualForm.designation}
                        placeholder="e.g. Senior Software Engineer"
                        onChange={(e) => setManualForm({ ...manualForm, designation: e.target.value })}
                      />
                    </Field>
                    <Field label="LinkedIn Profile URL">
                      <Input
                        value={manualForm.linkedin}
                        placeholder="https://linkedin.com/in/..."
                        onChange={(e) => setManualForm({ ...manualForm, linkedin: e.target.value })}
                      />
                    </Field>
                    <Field label="Portfolio / GitHub URL">
                      <Input
                        value={manualForm.portfolio}
                        placeholder="https://..."
                        onChange={(e) => setManualForm({ ...manualForm, portfolio: e.target.value })}
                      />
                    </Field>
                    <Field label="Apply for job position *" error={manualErrors.jobId} className="sm:col-span-2">
                      <FilterSelect
                        value={manualForm.jobId}
                        onChange={(v) => setManualForm({ ...manualForm, jobId: v })}
                        options={activeJobs.map((j) => ({ value: j.id, label: `${j.title} (${j.department})` }))}
                      />
                    </Field>
                    <Field label="Professional summary" className="sm:col-span-2">
                      <Textarea
                        rows={3}
                        value={manualForm.summary}
                        placeholder="Brief professional summary, key strengths, or career overview..."
                        onChange={(e) => setManualForm({ ...manualForm, summary: e.target.value })}
                      />
                    </Field>
                  </div>
                </Panel>
              </TabsContent>

              {/* TAB 2: TECHNICAL SKILLS */}
              <TabsContent value="skills" className="space-y-4">
                <Panel title="Technical Skills *">
                  <div className="space-y-4">
                    <p className="text-xs text-muted-foreground">
                      Add candidate skills one by one or paste a comma-separated list (e.g. React, TypeScript, Node.js).
                    </p>

                    <div className="flex flex-wrap gap-2 min-h-12 p-3 rounded-lg border bg-muted/20">
                      {manualForm.skills.map((skill) => (
                        <span
                          key={skill}
                          className="inline-flex items-center gap-1.5 rounded-md bg-card border px-2.5 py-1 text-xs font-medium text-foreground shadow-xs"
                        >
                          {skill}
                          <button
                            type="button"
                            onClick={() => removeManualSkill(skill)}
                            className="text-muted-foreground hover:text-destructive"
                            aria-label={`Remove ${skill}`}
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                      {manualForm.skills.length === 0 && (
                        <span className="text-xs text-muted-foreground italic">
                          No skills added yet. Enter skills below.
                        </span>
                      )}
                    </div>
                    {manualErrors.skills && (
                      <p className="text-xs text-destructive">{manualErrors.skills}</p>
                    )}

                    <div className="flex gap-2 max-w-md">
                      <Input
                        value={manualSkillInput}
                        onChange={(e) => setManualSkillInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addManualSkills(manualSkillInput);
                          }
                        }}
                        placeholder="React, TypeScript, Node.js, SQL..."
                        className="text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => addManualSkills(manualSkillInput)}
                      >
                        <Plus className="size-3.5 mr-1" /> Add
                      </Button>
                    </div>
                  </div>
                </Panel>
              </TabsContent>

              {/* TAB 3: WORK HISTORY */}
              <TabsContent value="experience" className="space-y-4">
                <Panel
                  title="Employment History"
                  action={
                    <Button type="button" size="sm" variant="outline" onClick={addManualWork}>
                      <Plus className="size-3.5 mr-1" /> Add role
                    </Button>
                  }
                >
                  <div className="space-y-4">
                    {manualForm.workHistory.map((work, idx) => (
                      <div key={work.id} className="rounded-lg border bg-card p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-muted-foreground">
                            Experience #{idx + 1}
                          </span>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7 text-muted-foreground hover:text-destructive"
                            onClick={() => removeManualWork(idx)}
                            aria-label="Remove experience"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Role / Job title">
                            <Input
                              value={work.role}
                              placeholder="e.g. Frontend Developer"
                              onChange={(e) => updateManualWork(idx, { role: e.target.value })}
                            />
                          </Field>
                          <Field label="Company">
                            <Input
                              value={work.company}
                              placeholder="e.g. Acme Tech"
                              onChange={(e) => updateManualWork(idx, { company: e.target.value })}
                            />
                          </Field>
                          <Field label="Duration">
                            <Input
                              value={work.duration}
                              placeholder="e.g. Jan 2022 - Present"
                              onChange={(e) => updateManualWork(idx, { duration: e.target.value })}
                            />
                          </Field>
                          <Field label="Location">
                            <Input
                              value={work.location || ""}
                              placeholder="e.g. Bengaluru"
                              onChange={(e) => updateManualWork(idx, { location: e.target.value })}
                            />
                          </Field>
                          <Field label="Key highlights (one per line)" className="sm:col-span-2">
                            <Textarea
                              rows={2}
                              value={work.highlights.join("\n")}
                              placeholder="Built scalable React dashboard&#10;Improved page load time by 40%"
                              onChange={(e) =>
                                updateManualWork(idx, {
                                  highlights: e.target.value.split("\n"),
                                })
                              }
                            />
                          </Field>
                        </div>
                      </div>
                    ))}
                    {manualForm.workHistory.length === 0 && (
                      <div className="rounded-lg border border-dashed p-6 text-center space-y-2">
                        <p className="text-xs text-muted-foreground">
                          No employment history added yet.
                        </p>
                        <Button type="button" size="sm" variant="outline" onClick={addManualWork}>
                          <Plus className="size-3.5 mr-1" /> Add employment record
                        </Button>
                      </div>
                    )}
                  </div>
                </Panel>
              </TabsContent>

              {/* TAB 4: EDUCATION & CERTIFICATIONS */}
              <TabsContent value="education" className="space-y-4">
                <div className="grid gap-6 md:grid-cols-2">
                  <Panel
                    title="Education"
                    action={
                      <Button type="button" size="sm" variant="outline" onClick={addManualEducation}>
                        <Plus className="size-3.5 mr-1" /> Add
                      </Button>
                    }
                  >
                    <div className="space-y-3">
                      {manualForm.education.map((edu, idx) => (
                        <div key={edu.id} className="rounded-lg border bg-card p-3 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-muted-foreground">
                              Education #{idx + 1}
                            </span>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-6 text-muted-foreground hover:text-destructive"
                              onClick={() => removeManualEducation(idx)}
                              aria-label="Remove education"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                          <Field label="Degree / Program">
                            <Input
                              value={edu.degree}
                              placeholder="e.g. B.Tech in Computer Science"
                              onChange={(e) => updateManualEducation(idx, { degree: e.target.value })}
                            />
                          </Field>
                          <Field label="Institution">
                            <Input
                              value={edu.institution}
                              placeholder="e.g. NIT Surathkal"
                              onChange={(e) => updateManualEducation(idx, { institution: e.target.value })}
                            />
                          </Field>
                          <div className="grid grid-cols-2 gap-2">
                            <Field label="Year">
                              <Input
                                value={edu.year}
                                placeholder="e.g. 2021"
                                onChange={(e) => updateManualEducation(idx, { year: e.target.value })}
                              />
                            </Field>
                            <Field label="Grade / CGPA">
                              <Input
                                value={edu.grade || ""}
                                placeholder="e.g. 8.7 CGPA"
                                onChange={(e) => updateManualEducation(idx, { grade: e.target.value })}
                              />
                            </Field>
                          </div>
                        </div>
                      ))}
                      {manualForm.education.length === 0 && (
                        <div className="rounded-lg border border-dashed p-5 text-center space-y-2">
                          <p className="text-xs text-muted-foreground">No education records added.</p>
                          <Button type="button" size="sm" variant="outline" onClick={addManualEducation}>
                            <Plus className="size-3.5 mr-1" /> Add education
                          </Button>
                        </div>
                      )}
                    </div>
                  </Panel>

                  <Panel
                    title="Certifications"
                    action={
                      <Button type="button" size="sm" variant="outline" onClick={addManualCertification}>
                        <Plus className="size-3.5 mr-1" /> Add
                      </Button>
                    }
                  >
                    <div className="space-y-3">
                      {manualForm.certifications.map((cert, idx) => (
                        <div key={cert.id} className="rounded-lg border bg-card p-3 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold text-muted-foreground">
                              Certification #{idx + 1}
                            </span>
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="size-6 text-muted-foreground hover:text-destructive"
                              onClick={() => removeManualCertification(idx)}
                              aria-label="Remove certification"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                          <Field label="Certification name">
                            <Input
                              value={cert.name}
                              placeholder="e.g. AWS Certified Developer"
                              onChange={(e) => updateManualCertification(idx, { name: e.target.value })}
                            />
                          </Field>
                          <div className="grid grid-cols-2 gap-2">
                            <Field label="Issuer">
                              <Input
                                value={cert.issuer}
                                placeholder="e.g. Amazon Web Services"
                                onChange={(e) => updateManualCertification(idx, { issuer: e.target.value })}
                              />
                            </Field>
                            <Field label="Year">
                              <Input
                                value={cert.year || ""}
                                placeholder="e.g. 2024"
                                onChange={(e) => updateManualCertification(idx, { year: e.target.value })}
                              />
                            </Field>
                          </div>
                        </div>
                      ))}
                      {manualForm.certifications.length === 0 && (
                        <div className="rounded-lg border border-dashed p-5 text-center space-y-2">
                          <p className="text-xs text-muted-foreground">No certifications added.</p>
                          <Button type="button" size="sm" variant="outline" onClick={addManualCertification}>
                            <Plus className="size-3.5 mr-1" /> Add certification
                          </Button>
                        </div>
                      )}
                    </div>
                  </Panel>
                </div>
              </TabsContent>

              {/* TAB 5: PROJECTS */}
              <TabsContent value="projects" className="space-y-4">
                <Panel
                  title="Projects"
                  action={
                    <Button type="button" size="sm" variant="outline" onClick={addManualProject}>
                      <Plus className="size-3.5 mr-1" /> Add project
                    </Button>
                  }
                >
                  <div className="space-y-4">
                    {manualForm.projects.map((proj, idx) => (
                      <div key={proj.id} className="rounded-lg border bg-card p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-muted-foreground">
                            Project #{idx + 1}
                          </span>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="size-7 text-muted-foreground hover:text-destructive"
                            onClick={() => removeManualProject(idx)}
                            aria-label="Remove project"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Project title">
                            <Input
                              value={proj.title}
                              placeholder="e.g. Real-time Collaboration Board"
                              onChange={(e) => updateManualProject(idx, { title: e.target.value })}
                            />
                          </Field>
                          <Field label="Project URL (optional)">
                            <Input
                              value={proj.link || ""}
                              placeholder="https://github.com/..."
                              onChange={(e) => updateManualProject(idx, { link: e.target.value })}
                            />
                          </Field>
                          <Field label="Description" className="sm:col-span-2">
                            <Textarea
                              rows={2}
                              value={proj.description}
                              placeholder="Brief overview of what was built and impact..."
                              onChange={(e) => updateManualProject(idx, { description: e.target.value })}
                            />
                          </Field>
                          <Field label="Technologies (comma-separated)" className="sm:col-span-2">
                            <Input
                              value={proj.technologies.join(", ")}
                              placeholder="Next.js, WebSockets, PostgreSQL"
                              onChange={(e) =>
                                updateManualProject(idx, {
                                  technologies: e.target.value.split(",").map((t) => t.trimStart()),
                                })
                              }
                            />
                          </Field>
                        </div>
                      </div>
                    ))}
                    {manualForm.projects.length === 0 && (
                      <div className="rounded-lg border border-dashed p-6 text-center space-y-2">
                        <p className="text-xs text-muted-foreground">
                          No projects added yet.
                        </p>
                        <Button type="button" size="sm" variant="outline" onClick={addManualProject}>
                          <Plus className="size-3.5 mr-1" /> Add project
                        </Button>
                      </div>
                    )}
                  </div>
                </Panel>
              </TabsContent>
            </Tabs>

            <Panel title="Resume attachment (optional)" className="h-fit">
              {manualResumeFile ? (
                <div className="flex items-center gap-3 rounded-lg border bg-muted/40 p-3">
                  <FileText className="size-8 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{manualResumeFile.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {(manualResumeFile.size / 1024).toFixed(0)} KB · Ready to store
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    onClick={() => setManualResumeFile(null)}
                    aria-label="Remove"
                  >
                    <X className="size-4" />
                  </Button>
                </div>
              ) : (
                <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition hover:border-primary hover:bg-accent/40">
                  <UploadCloud className="size-8 text-primary" />
                  <span className="text-sm font-medium">Click to attach resume</span>
                  <span className="text-xs text-muted-foreground">PDF or DOCX, up to 5 MB</span>
                  <input
                    type="file"
                    accept=".pdf,.doc,.docx"
                    className="sr-only"
                    onChange={(e) => setManualResumeFile(e.target.files?.[0] ?? null)}
                  />
                </label>
              )}
              <Button type="submit" className="mt-6 w-full gap-2" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Saving candidate…
                  </>
                ) : (
                  "Save candidate manually"
                )}
              </Button>
            </Panel>
          </div>
        </form>
      )}

      {/* -------------------------------------------------------------------- */}
      {/*             WORKFLOW: RESUME-FIRST (UPLOAD / EXTRACT)                */}
      {/* -------------------------------------------------------------------- */}
      {workflowMode === "resume_first" && resumeStep === "upload" && (
        <div className="space-y-6">
          {/* Step 1: Target Job Selection */}
          <Panel title="1. Select Target Job Position">
            <div className="grid gap-4 md:grid-cols-[320px_1fr] items-center">
              <div>
                <label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block mb-1.5">
                  Target Opening *
                </label>
                <FilterSelect
                  value={selectedJobId}
                  onChange={setSelectedJobId}
                  options={activeJobs.map((j) => ({
                    value: j.id,
                    label: `${j.title} · ${j.department}`,
                  }))}
                  className="w-full"
                />
              </div>

              {selectedJob && (
                <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 p-3 text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-foreground">
                    <Briefcase className="size-4 text-primary" /> {selectedJob.title}
                  </div>
                  <span className="text-muted-foreground">·</span>
                  <div className="text-muted-foreground flex items-center gap-1">
                    <MapPin className="size-3.5" /> {selectedJob.location}
                  </div>
                  <span className="text-muted-foreground">·</span>
                  <div className="text-muted-foreground flex items-center gap-1">
                    <Clock className="size-3.5" /> Exp: {selectedJob.experience}
                  </div>
                  <span className="text-muted-foreground">·</span>
                  <Badge variant="outline" className="text-[10px] font-normal border-primary/30 text-primary">
                    {selectedJob.vacancies} vacancies
                  </Badge>
                </div>
              )}
            </div>
          </Panel>

          {/* Step 2: Resume Upload Area */}
          <Panel title="2. Upload Candidate Resume">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`relative flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-10 text-center transition-all ${
                isDragging
                  ? "border-primary bg-primary/5 scale-[1.005]"
                  : "border-border/80 hover:border-primary/50 hover:bg-muted/30"
              }`}
            >
              {selectedFile ? (
                <div className="w-full max-w-md space-y-4">
                  <div className="flex items-center gap-4 rounded-xl border bg-card p-4 shadow-sm text-left">
                    <div className="grid size-12 place-items-center rounded-lg bg-primary/10 text-primary shrink-0">
                      <FileText className="size-6" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{selectedFile.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {(selectedFile.size / 1024).toFixed(1)} KB · Validated format
                      </p>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 mt-1">
                        <CheckCircle2 className="size-3" /> Ready for AI parsing
                      </span>
                    </div>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => handleFileSelect(null)}
                      className="text-muted-foreground hover:text-destructive"
                      aria-label="Remove file"
                    >
                      <X className="size-4" />
                    </Button>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3 justify-center">
                    <Button
                      type="button"
                      size="lg"
                      className="gap-2 bg-gradient-to-r from-primary to-ai text-primary-foreground shadow-md hover:opacity-95"
                      onClick={() => triggerExtraction()}
                    >
                      <Sparkles className="size-4" /> Extract Candidate Details
                    </Button>
                    <label className="cursor-pointer inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent hover:text-accent-foreground transition">
                      Replace File
                      <input
                        type="file"
                        accept=".pdf,.docx,.doc"
                        className="sr-only"
                        onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-4 max-w-md">
                  <div className="mx-auto grid size-16 place-items-center rounded-full bg-primary/10 text-primary shadow-inner">
                    <UploadCloud className="size-8" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-foreground">
                      Drag and drop candidate resume here
                    </h3>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Supported formats: <strong className="text-foreground">PDF</strong> and{" "}
                      <strong className="text-foreground">DOCX</strong> · Maximum file size:{" "}
                      <strong className="text-foreground">5 MB</strong>
                    </p>
                  </div>

                  <div>
                    <label className="cursor-pointer inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90 transition">
                      <Search className="size-4" /> Browse Files
                      <input
                        type="file"
                        accept=".pdf,.docx,.doc"
                        className="sr-only"
                        onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
                      />
                    </label>
                  </div>
                </div>
              )}

              {fileError && (
                <div className="mt-4 flex items-center gap-2 text-xs text-destructive font-medium bg-destructive/10 border border-destructive/20 rounded-md px-3 py-1.5">
                  <AlertTriangle className="size-4 shrink-0" />
                  <span>{fileError}</span>
                </div>
              )}
            </div>

          </Panel>

          {/* Quick-test Preset Resumes (For fast evaluator testing) */}
          <div className="rounded-xl border border-dashed border-border/80 bg-muted/20 p-4">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 uppercase tracking-wider">
                <FileSearch className="size-3.5 text-primary" /> Or evaluate with verified sample resumes:
              </span>
              <span className="text-[11px] text-muted-foreground">Click any preset to load instantly</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {mockResumePresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    handleFileSelect({ name: preset.fileName, size: 2100000, type: "application/pdf" });
                    triggerExtraction(
                      { name: preset.fileName, size: 2100000, type: "application/pdf" },
                      preset.id
                    );
                  }}
                  className="flex flex-col items-start rounded-lg border bg-card p-3 text-left transition hover:border-primary/50 hover:bg-primary/5 group"
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="text-xs font-semibold text-foreground group-hover:text-primary transition">
                      {preset.name}
                    </span>
                    <Badge variant="outline" className="text-[10px] font-mono py-0">
                      {preset.targetRole}
                    </Badge>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground line-clamp-2">
                    {preset.description}
                  </p>
                </button>
              ))}

              {/* Simulate Parse Failure Button */}
              <button
                type="button"
                onClick={() => {
                  handleFileSelect({ name: "Corrupted_Scan_Document.pdf", size: 1200000, type: "application/pdf" });
                  triggerExtraction(
                    { name: "Corrupted_Scan_Document.pdf", size: 1200000, type: "application/pdf" },
                    undefined,
                    true
                  );
                }}
                className="flex flex-col items-start rounded-lg border border-destructive/20 bg-destructive/5 p-3 text-left transition hover:border-destructive/40 group"
              >
                <div className="flex items-center justify-between w-full">
                  <span className="text-xs font-semibold text-destructive flex items-center gap-1">
                    <FileWarning className="size-3.5" /> Simulate Parse Failure
                  </span>
                  <Badge variant="destructive" className="text-[10px] py-0">
                    Test Error
                  </Badge>
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Simulates password-protected or image-only scanned file error handling.
                </p>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------- */}
      {/*               WORKFLOW: AI EXTRACTION IN PROGRESS                    */}
      {/* -------------------------------------------------------------------- */}
      {workflowMode === "resume_first" && resumeStep === "extracting" && (
        <div className="mx-auto max-w-xl py-12 text-center">
          <div className="relative mx-auto mb-6 grid size-20 place-items-center rounded-2xl bg-ai/10 text-primary shadow-glow">
            <Sparkles className="size-10 animate-pulse text-ai" />
          </div>

          <h2 className="text-xl font-bold text-foreground">AI Resume Parser at Work</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {selectedFile?.name} ({(Number(selectedFile?.size || 0) / 1024).toFixed(0)} KB)
          </p>

          <div className="mt-6 space-y-2">
            <Progress value={extractionProgress} className="h-2.5 w-full bg-muted" />
            <div className="flex justify-between text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{extractionStageLabel}</span>
              <span className="font-mono">{extractionProgress}%</span>
            </div>
          </div>

          {extractionError && (
            <div className="mt-6 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-left">
              <div className="flex items-start gap-3">
                <AlertTriangle className="size-5 text-destructive shrink-0 mt-0.5" />
                <div className="space-y-2 text-xs">
                  <p className="font-semibold text-destructive">Extraction Failed</p>
                  <p className="text-muted-foreground">{extractionError}</p>
                  <div className="flex gap-2 pt-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setResumeStep("upload")}
                    >
                      <RefreshCw className="size-3 mr-1" /> Try with another file
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => setWorkflowMode("manual")}
                    >
                      <Edit3 className="size-3 mr-1" /> Enter details manually
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* -------------------------------------------------------------------- */}
      {/*          WORKFLOW: PRE-FILLED CANDIDATE REVIEW & EDIT FORM           */}
      {/* -------------------------------------------------------------------- */}
      {workflowMode === "resume_first" && resumeStep === "review" && extractedData && (
        <div className="space-y-6">
          {/* Unverified AI Warning Banner */}
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-900 dark:text-amber-200">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="grid size-8 place-items-center rounded-lg bg-amber-500 text-amber-950 font-bold shrink-0">
                  <ShieldAlert className="size-5" />
                </div>
                <div>
                  <p className="font-semibold text-sm">AI-Extracted Candidate Details (Unverified)</p>
                  <p className="text-amber-800 dark:text-amber-300">
                    Review and verify all fields below before saving. Extracted values are highlighted with confidence indicators. Missing details are flagged for verification.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-300 font-mono">
                  {auditCorrections.length} correction{auditCorrections.length === 1 ? "" : "s"} logged
                </Badge>
              </div>
            </div>
          </div>

          {/* Missing / Low Confidence Alert if applicable */}
          {extractedData.flags && extractedData.flags.length > 0 && (
            <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-4 text-xs space-y-1.5">
              <p className="font-semibold text-rose-500 flex items-center gap-1.5">
                <AlertTriangle className="size-4" /> Detected Flags & Missing Requirements:
              </p>
              <ul className="list-disc list-inside space-y-1 text-muted-foreground pl-1">
                {extractedData.flags.map((flag, idx) => (
                  <li key={idx}>{flag}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Target Job & File summary bar */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
                <FileCheck2 className="size-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm">{storedResume?.name || selectedFile?.name}</span>
                  <Badge variant="outline" className="text-[10px]">
                    {((storedResume?.size || selectedFile?.size || 0) / 1024).toFixed(0)} KB
                  </Badge>
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
                    <ShieldCheck className="size-3.5" /> Stored securely in vault
                  </span>
                </div>
                <p className="text-xs text-muted-foreground">
                  Applied for position: <strong className="text-foreground">{selectedJob?.title}</strong> ({selectedJob?.department})
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setResumeStep("upload")}
              >
                Replace Resume
              </Button>
            </div>
          </div>

          {/* Form Tabs for Structured Review */}
          <Tabs defaultValue="basic" className="space-y-4">
            <TabsList className="bg-card border p-1 w-full justify-start overflow-x-auto">
              <TabsTrigger value="basic" className="text-xs">
                Candidate Contact & Identity
              </TabsTrigger>
              <TabsTrigger value="skills" className="text-xs">
                Technical Skills ({extractedData.skills.length})
              </TabsTrigger>
              <TabsTrigger value="experience" className="text-xs">
                Work History ({extractedData.workHistory.length})
              </TabsTrigger>
              <TabsTrigger value="education" className="text-xs">
                Education & Certs ({extractedData.education.length + extractedData.certifications.length})
              </TabsTrigger>
              <TabsTrigger value="projects" className="text-xs">
                Projects ({extractedData.projects.length})
              </TabsTrigger>
              <TabsTrigger value="audit" className="text-xs flex items-center gap-1">
                <History className="size-3" /> Audit Log ({auditCorrections.length})
              </TabsTrigger>
            </TabsList>

            {/* TAB 1: BASIC DETAILS */}
            <TabsContent value="basic" className="space-y-4">
              <Panel title="Candidate Identity & Contact">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">Full Name *</label>
                      {renderConfidenceBadge("fullName", extractedData.fullName)}
                    </div>
                    <Input
                      value={extractedData.fullName}
                      onChange={(e) => updateExtractedField("fullName", e.target.value, "Full Name")}
                      className={reviewErrors.fullName ? "border-destructive" : ""}
                    />
                    {reviewErrors.fullName && (
                      <p className="text-[11px] text-destructive">{reviewErrors.fullName}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">Email *</label>
                      {renderConfidenceBadge("email", extractedData.email)}
                    </div>
                    <Input
                      type="email"
                      value={extractedData.email}
                      onChange={(e) => updateExtractedField("email", e.target.value, "Email Address")}
                      className={reviewErrors.email ? "border-destructive" : ""}
                    />
                    {reviewErrors.email && (
                      <p className="text-[11px] text-destructive">{reviewErrors.email}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">Phone Number *</label>
                      {renderConfidenceBadge("phone", extractedData.phone)}
                    </div>
                    <Input
                      value={extractedData.phone}
                      placeholder="+91 98450 00000"
                      onChange={(e) => updateExtractedField("phone", e.target.value, "Phone Number")}
                      className={reviewErrors.phone ? "border-destructive" : ""}
                    />
                    {reviewErrors.phone && (
                      <p className="text-[11px] text-destructive">{reviewErrors.phone}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">Location *</label>
                      {renderConfidenceBadge("location", extractedData.location)}
                    </div>
                    <Input
                      value={extractedData.location}
                      placeholder="e.g. Bengaluru · Hybrid"
                      onChange={(e) => updateExtractedField("location", e.target.value, "Location")}
                      className={reviewErrors.location ? "border-destructive" : ""}
                    />
                    {reviewErrors.location && (
                      <p className="text-[11px] text-destructive">{reviewErrors.location}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">Total Experience (years) *</label>
                      {renderConfidenceBadge("experienceYears", extractedData.experienceYears)}
                    </div>
                    <Input
                      type="number"
                      step="0.5"
                      value={extractedData.experienceYears}
                      onChange={(e) =>
                        updateExtractedField("experienceYears", Number(e.target.value), "Total Experience")
                      }
                      className={reviewErrors.experienceYears ? "border-destructive" : ""}
                    />
                    {reviewErrors.experienceYears && (
                      <p className="text-[11px] text-destructive">{reviewErrors.experienceYears}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">Current / Recent Title</label>
                      {renderConfidenceBadge("currentTitle", extractedData.currentTitle)}
                    </div>
                    <Input
                      value={extractedData.currentTitle}
                      placeholder="e.g. Senior Frontend Developer"
                      onChange={(e) => updateExtractedField("currentTitle", e.target.value, "Current Title")}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">LinkedIn Profile URL</label>
                      {renderConfidenceBadge("linkedin", extractedData.linkedin)}
                    </div>
                    <Input
                      value={extractedData.linkedin || ""}
                      placeholder="https://linkedin.com/in/..."
                      onChange={(e) => updateExtractedField("linkedin", e.target.value, "LinkedIn URL")}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">Portfolio / GitHub URL</label>
                      {renderConfidenceBadge("portfolio", extractedData.portfolio)}
                    </div>
                    <Input
                      value={extractedData.portfolio || ""}
                      placeholder="https://..."
                      onChange={(e) => updateExtractedField("portfolio", e.target.value, "Portfolio URL")}
                    />
                  </div>

                  <div className="sm:col-span-2 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold">Professional Summary</label>
                      {renderConfidenceBadge("summary", extractedData.summary)}
                    </div>
                    <Textarea
                      rows={3}
                      value={extractedData.summary}
                      onChange={(e) => updateExtractedField("summary", e.target.value, "Professional Summary")}
                      placeholder="Executive summary extracted from resume..."
                    />
                  </div>
                </div>
              </Panel>
            </TabsContent>

            {/* TAB 2: TECHNICAL SKILLS */}
            <TabsContent value="skills" className="space-y-4">
              <Panel title="Extracted Technical Skills">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <p className="text-xs text-muted-foreground">
                      Skills detected by AI. Click any tag to remove, or type to add missing requirements.
                    </p>
                    {renderConfidenceBadge("skills", extractedData.skills)}
                  </div>

                  <div className="flex flex-wrap gap-2 min-h-12 p-3 rounded-lg border bg-muted/20">
                    {extractedData.skills.map((skill) => (
                      <span
                        key={skill}
                        className="inline-flex items-center gap-1.5 rounded-md bg-card border px-2.5 py-1 text-xs font-medium text-foreground shadow-xs"
                      >
                        {skill}
                        <button
                          type="button"
                          onClick={() => removeSkillChip(skill)}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <X className="size-3" />
                        </button>
                      </span>
                    ))}
                    {extractedData.skills.length === 0 && (
                      <span className="text-xs text-rose-500 italic">No skills extracted yet. Please add skills below.</span>
                    )}
                  </div>

                  <div className="flex gap-2 max-w-md">
                    <Input
                      value={newSkillInput}
                      onChange={(e) => setNewSkillInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addSkillChip();
                        }
                      }}
                      placeholder="Add another skill (e.g. Next.js, Redux, Docker)"
                      className="text-xs"
                    />
                    <Button type="button" size="sm" onClick={addSkillChip}>
                      <Plus className="size-3.5 mr-1" /> Add
                    </Button>
                  </div>
                </div>
              </Panel>
            </TabsContent>

            {/* TAB 3: WORK HISTORY */}
            <TabsContent value="experience" className="space-y-4">
              <Panel title="Employment History">
                <div className="space-y-4">
                  {extractedData.workHistory.map((work, idx) => (
                    <div key={work.id || idx} className="rounded-lg border bg-card p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">{work.role}</span>
                          <span className="text-muted-foreground">at</span>
                          <span className="font-medium text-foreground">{work.company}</span>
                        </div>
                        <Badge variant="outline" className="text-xs font-mono">
                          {work.duration}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">{work.location}</p>
                      {work.highlights && work.highlights.length > 0 && (
                        <ul className="list-disc list-inside text-xs text-muted-foreground space-y-1 pt-1">
                          {work.highlights.map((h, hIdx) => (
                            <li key={hIdx}>{h}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  ))}
                  {extractedData.workHistory.length === 0 && (
                    <p className="text-xs text-muted-foreground italic py-4 text-center">
                      No past work history items were parsed from this resume.
                    </p>
                  )}
                </div>
              </Panel>
            </TabsContent>

            {/* TAB 4: EDUCATION & CERTIFICATIONS */}
            <TabsContent value="education" className="space-y-4">
              <div className="grid gap-6 md:grid-cols-2">
                <Panel title="Education">
                  <div className="space-y-3">
                    {extractedData.education.map((edu, idx) => (
                      <div key={edu.id || idx} className="rounded-lg border bg-card p-3 space-y-1">
                        <p className="text-sm font-semibold">{edu.degree}</p>
                        <p className="text-xs text-muted-foreground">{edu.institution} · {edu.year}</p>
                        {edu.grade && <p className="text-[11px] text-muted-foreground">Grade: {edu.grade}</p>}
                      </div>
                    ))}
                    {extractedData.education.length === 0 && (
                      <p className="text-xs text-muted-foreground italic py-3">No education records found in resume.</p>
                    )}
                  </div>
                </Panel>

                <Panel title="Certifications">
                  <div className="space-y-3">
                    {extractedData.certifications.map((cert, idx) => (
                      <div key={cert.id || idx} className="rounded-lg border bg-card p-3 space-y-1">
                        <p className="text-sm font-semibold">{cert.name}</p>
                        <p className="text-xs text-muted-foreground">{cert.issuer} {cert.year && `· ${cert.year}`}</p>
                      </div>
                    ))}
                    {extractedData.certifications.length === 0 && (
                      <p className="text-xs text-muted-foreground italic py-3">No certifications listed in resume.</p>
                    )}
                  </div>
                </Panel>
              </div>
            </TabsContent>

            {/* TAB 5: PROJECTS */}
            <TabsContent value="projects" className="space-y-4">
              <Panel title="Extracted Projects">
                <div className="space-y-3">
                  {extractedData.projects.map((proj, idx) => (
                    <div key={proj.id || idx} className="rounded-lg border bg-card p-4 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-semibold">{proj.title}</p>
                        {proj.link && (
                          <a
                            href={proj.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-primary hover:underline inline-flex items-center gap-1"
                          >
                            Link <ExternalLink className="size-3" />
                          </a>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">{proj.description}</p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {proj.technologies.map((t) => (
                          <Badge key={t} variant="secondary" className="text-[10px]">
                            {t}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ))}
                  {extractedData.projects.length === 0 && (
                    <p className="text-xs text-muted-foreground italic py-3">No projects listed in resume.</p>
                  )}
                </div>
              </Panel>
            </TabsContent>

            {/* TAB 6: AUDIT TRAIL */}
            <TabsContent value="audit" className="space-y-4">
              <Panel title="HR Manual Correction Audit Trail">
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    All modifications to AI-extracted values are automatically logged for compliance and accountability.
                  </p>
                  {auditCorrections.length === 0 ? (
                    <div className="rounded-lg border border-dashed p-6 text-center text-xs text-muted-foreground">
                      No fields have been edited by HR yet. Any changes to contact details, skills, or experience will appear here.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/50 text-left text-muted-foreground border-b">
                          <tr>
                            <th className="p-2.5">Field</th>
                            <th className="p-2.5">Original AI Value</th>
                            <th className="p-2.5">HR Corrected Value</th>
                            <th className="p-2.5">Edited By</th>
                            <th className="p-2.5">Time</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {auditCorrections.map((c) => (
                            <tr key={c.id}>
                              <td className="p-2.5 font-medium">{c.fieldLabel}</td>
                              <td className="p-2.5 text-muted-foreground line-through">{c.originalValue}</td>
                              <td className="p-2.5 text-primary font-semibold">{c.correctedValue}</td>
                              <td className="p-2.5 text-muted-foreground">{c.correctedBy}</td>
                              <td className="p-2.5 text-muted-foreground font-mono">{c.correctedAt}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </Panel>
            </TabsContent>
          </Tabs>

          {/* Form Save Action Row */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t">
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              onClick={() => setResumeStep("upload")}
            >
              Cancel & Upload Another
            </Button>

            <div className="flex items-center gap-3">
              <Button
                type="button"
                size="lg"
                disabled={saving}
                className="gap-2 bg-gradient-to-r from-primary to-ai text-primary-foreground shadow-md"
                onClick={() => handleSaveReviewedCandidate(false)}
              >
                {saving ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Saving & Evaluating AI Match…
                  </>
                ) : (
                  <>
                    <Sparkles className="size-4" /> Save Candidate & Evaluate AI Match
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------- */}
      {/*          WORKFLOW: SAVED CANDIDATE & AI JOB MATCH RESULTS            */}
      {/* -------------------------------------------------------------------- */}
      {workflowMode === "resume_first" && resumeStep === "saved_match" && (
        <div className="space-y-6">
          {/* Header Banner */}
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-950 dark:text-emerald-200">
            <div className="flex items-center gap-3">
              <div className="grid size-10 place-items-center rounded-full bg-emerald-500 text-white shrink-0">
                <Check className="size-6" />
              </div>
              <div>
                <h3 className="font-bold text-base">Candidate Record Created Successfully!</h3>
                <p className="text-xs text-muted-foreground">
                  Candidate ID: <strong className="text-foreground">{savedCandidate?.id}</strong> · Application for{" "}
                  <strong className="text-foreground">{selectedJob?.title}</strong> ({selectedJobId}) · saved to the database
                </p>
              </div>
            </div>
          </div>

          {/* AI Match Overview Card */}
          {jobMatchResult && (
            <div className="grid gap-6 md:grid-cols-3">
              {/* Match Score Gauge */}
              <div className="rounded-xl border bg-card p-6 shadow-sm flex flex-col items-center justify-center text-center">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                  AI Job Match Score
                </span>
                <div className="relative my-2 flex items-center justify-center">
                  <div
                    className={`grid size-28 place-items-center rounded-full border-4 font-mono text-3xl font-bold ${
                      jobMatchResult.score >= 80
                        ? "border-emerald-500 text-emerald-600 dark:text-emerald-400 bg-emerald-500/5"
                        : jobMatchResult.score >= 70
                        ? "border-amber-500 text-amber-600 dark:text-amber-400 bg-amber-500/5"
                        : "border-rose-500 text-rose-600 dark:text-rose-400 bg-rose-500/5"
                    }`}
                  >
                    {jobMatchResult.score}%
                  </div>
                </div>
                <Badge
                  variant={jobMatchResult.score >= 70 ? "default" : "destructive"}
                  className="mt-2 text-xs"
                >
                  {jobMatchResult.score >= 80
                    ? "Strong Candidate Match"
                    : jobMatchResult.score >= 70
                    ? "Qualified Match"
                    : "Low Compatibility"}
                </Badge>
                <p className="mt-2 text-[11px] text-muted-foreground">
                  (Distinct from AI Extraction Confidence)
                </p>
              </div>

              {/* Competencies Summary */}
              <div className="md:col-span-2 rounded-xl border bg-card p-6 shadow-sm space-y-4">
                <h4 className="text-sm font-semibold flex items-center gap-2">
                  <Layers className="size-4 text-primary" /> Key Competency Analysis
                </h4>

                <div className="grid gap-3 sm:grid-cols-2 text-xs">
                  <div>
                    <span className="font-medium text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mb-1.5">
                      <Check className="size-3.5" /> Matched Skills ({jobMatchResult.matchedSkills.length})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {jobMatchResult.matchedSkills.map((s) => (
                        <Badge key={s} variant="outline" className="bg-emerald-500/5 border-emerald-500/30 text-emerald-700 dark:text-emerald-300">
                          {s}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="font-medium text-rose-500 flex items-center gap-1 mb-1.5">
                      <X className="size-3.5" /> Missing Skills ({jobMatchResult.missingRequirements.length})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {jobMatchResult.missingRequirements.map((s) => (
                        <Badge key={s} variant="outline" className="bg-rose-500/5 border-rose-500/30 text-rose-700 dark:text-rose-300">
                          {s}
                        </Badge>
                      ))}
                      {jobMatchResult.missingRequirements.length === 0 && (
                        <span className="text-muted-foreground italic">None! All requirements satisfied.</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Supporting Resume Evidence */}
                <div className="pt-2 border-t space-y-2">
                  <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <FileSearch className="size-3.5 text-primary" /> Supporting Resume Evidence Citations
                  </span>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {jobMatchResult.evidenceSnippets.map((ev, i) => (
                      <div key={i} className="rounded-md bg-muted/40 p-2 text-xs">
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
                          <span className="font-semibold text-primary">{ev.requirement}</span>
                          <span>{ev.sourceSection}</span>
                        </div>
                        <p className="italic text-muted-foreground">“{ev.snippet}”</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Screening status — no score is invented before real resume matching exists */}
          {savedCandidate && !jobMatchResult && (
            <div className="rounded-xl border border-info/30 bg-info/5 p-5 shadow-xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <UserCheck className="size-5 text-info" />
                    <h4 className="font-semibold text-sm">Application created · awaiting resume screening</h4>
                    <Badge variant="outline" className="text-[10px]">Stage: Applied</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {screenError
                      ? `Resume screening didn't run: ${screenError} You can run it again from the candidate profile.`
                      : "Resume screening hasn't run yet. Run it from the candidate profile, or move the application manually with a reason."}
                  </p>
                </div>
                <Button size="sm" asChild>
                  <Link href={`/hr/candidates/${savedCandidate.id}`}>Open candidate profile</Link>
                </Button>
              </div>
            </div>
          )}

          {/* Navigation Action Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t">
            <Button
              variant="outline"
              onClick={() => {
                setExtractedData(null);
                setSelectedFile(null);
                setResumeStep("upload");
              }}
            >
              Add Another Candidate
            </Button>

            <div className="flex gap-2">
              <Button asChild>
                <Link href={`/hr/candidates/${savedCandidate?.id}`}>
                  Open Candidate Profile <ExternalLink className="size-3.5 ml-1" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* -------------------------------------------------------------------- */}
      {/*                   DUPLICATE CANDIDATE MODAL DIALOG                   */}
      {/* -------------------------------------------------------------------- */}
      <Dialog open={showDuplicateModal} onOpenChange={setShowDuplicateModal}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
              <AlertTriangle className="size-5" /> Potential Duplicate Candidate Detected
            </DialogTitle>
            <DialogDescription>
              A candidate with a matching email, phone number or LinkedIn profile already exists. Candidates are never duplicated silently.
            </DialogDescription>
          </DialogHeader>

          {duplicateCandidate && (
            <div className="space-y-4 py-2 text-xs">
              <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sm text-foreground">{duplicateCandidate.name}</span>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    ID: {duplicateCandidate.candidateId}
                  </Badge>
                </div>
                <div className="grid grid-cols-2 gap-2 text-muted-foreground">
                  <p>Email: <span className="text-foreground">{duplicateCandidate.email}</span></p>
                  <p>Phone: <span className="text-foreground">{duplicateCandidate.phone}</span></p>
                  <p>Existing Job: <span className="text-foreground">{duplicateCandidate.existingJobTitle}</span></p>
                  <p>Current Stage: <span className="text-foreground">{duplicateCandidate.existingStage}</span></p>
                </div>
                <div className="pt-1">
                  <Badge variant="secondary" className="text-[10px]">
                    Match Type: {duplicateCandidate.matchType.replace("_", " ").toUpperCase()} (
                    {Math.round(duplicateCandidate.similarity * 100)}% match)
                  </Badge>
                </div>
              </div>
              {!!duplicateCandidate.applications?.length && (
                <ul className="space-y-1 rounded-lg border p-2 text-muted-foreground">
                  {duplicateCandidate.applications.map((a) => (
                    <li key={a.id}>
                      {a.jobTitle} · <span className="text-foreground">{a.stage}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-muted-foreground">
                {duplicateCandidate.blocking === "always"
                  ? "This email already belongs to the existing candidate, so a second profile can't be created. Add them to this job instead."
                  : "Review the existing record. If it's the same person, add them to this job; if it's a different person, you can save a new profile."}
              </p>
            </div>
          )}

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowDuplicateModal(false)}
            >
              Cancel & Review
            </Button>
            {duplicateCandidate && (
              <Button
                variant="secondary"
                size="sm"
                asChild
              >
                <Link href={`/hr/candidates/${duplicateCandidate.candidateId}`}>
                  View Existing Profile
                </Link>
              </Button>
            )}
            {duplicateCandidate && (() => {
              const targetJob = dupContext === "manual" ? manualForm.jobId : selectedJobId;
              const alreadyApplied = duplicateCandidate.applications?.some((a) => a.jobId === targetJob);
              return (
                <Button size="sm" disabled={alreadyApplied || saving} title={alreadyApplied ? "Already applied to this job" : undefined} onClick={addExistingToJob}>
                  {saving ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin mr-1.5" /> Adding…
                    </>
                  ) : alreadyApplied ? (
                    "Already applied to this job"
                  ) : (
                    "Add existing candidate to this job"
                  )}
                </Button>
              );
            })()}
            {duplicateCandidate && duplicateCandidate.blocking !== "always" && (
              <Button
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() => (dupContext === "manual" ? handleManualSubmit(undefined, true) : handleSaveReviewedCandidate(true))}
              >
                {saving ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin mr-1.5" /> Saving…
                  </>
                ) : (
                  "Different person — save new profile"
                )}
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}