"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CheckCircle2,
  AlertTriangle,
  FileText,
  UploadCloud,
  Sparkles,
  RefreshCw,
  X,
  Plus,
  Trash2,
  ShieldAlert,
  ShieldCheck,
  Check,
  Zap,
  Info,
  Clock,
  ExternalLink,
  Edit3,
  Flame,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FilterSelect, PageHeader, Panel, StatusBadge } from "@/components/ui-kit";
import { jobService } from "@/lib/mock/services";
import { smartResumeService, toDuplicateRecord, screenNewApplication } from "@/lib/smart-resume/service";
import { DuplicateCandidateError, actorName, candidateActions } from "@/lib/mock/store";
import { errorMessage } from "@/lib/api-client";
import { ExtractedResumeSchema } from "@/lib/smart-resume/types";
import type {
  ExtractedResume,
  JobMatchResult,
  DuplicateRecord,
  AuditCorrection,
  QuickUploadJob,
} from "@/lib/smart-resume/types";
import { cn } from "@/lib/utils";

export default function SmartResumeUploadPage() {
  const router = useRouter();
  const activeJobs = jobService.list().filter((j) => j.status === "Active");
  const [selectedJobId, setSelectedJobId] = useState(activeJobs[0]?.id ?? "J-101");
  const currentJob = activeJobs.find((j) => j.id === selectedJobId) ?? activeJobs[0];

  // Upload mode: "standard" vs "quick"
  const [uploadMode, setUploadMode] = useState<"standard" | "quick">("standard");

  // File state
  const [selectedFile, setSelectedFile] = useState<File | { name: string; size: number; type: string } | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);

  // Parsing state
  const [isParsing, setIsParsing] = useState(false);
  const [parseProgress, setParseProgress] = useState(0);
  const [parsingStep, setParsingStep] = useState<string>("");
  const [parseError, setParseError] = useState<string | null>(null);

  // Extracted data state
  const [originalExtraction, setOriginalExtraction] = useState<ExtractedResume | null>(null);
  const [formData, setFormData] = useState<ExtractedResume | null>(null);
  const [newSkillInput, setNewSkillInput] = useState("");

  // Audit corrections state
  const [auditCorrections, setAuditCorrections] = useState<AuditCorrection[]>([]);

  // Duplicate candidate state
  const [duplicateMatch, setDuplicateMatch] = useState<DuplicateRecord | null>(null);
  const [showDuplicateDialog, setShowDuplicateDialog] = useState(false);

  // Matching & Evaluation state
  const [matchResult, setMatchResult] = useState<JobMatchResult | null>(null);
  const [isMatching, setIsMatching] = useState(false);
  const [savedCandidateId, setSavedCandidateId] = useState<string | null>(null);
  const [confirmNotDuplicate, setConfirmNotDuplicate] = useState(false);

  // Quick upload queue state
  const [quickQueue, setQuickQueue] = useState<QuickUploadJob[]>(smartResumeService.getQuickUploadQueue());
  const [bulkFiles, setBulkFiles] = useState<File[]>([]);
  useEffect(() => smartResumeService.subscribeQuickUpload(() => setQuickQueue([...smartResumeService.getQuickUploadQueue()])), []);

  /** Bulk mode: validate every chosen/dropped file, keep the valid ones (no duplicates by name + size). */
  const addBulkFiles = (list: FileList | File[] | null | undefined) => {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    const bad: string[] = [];
    const good = files.filter((f) => {
      const v = smartResumeService.validateFile(f);
      if (!v.valid) bad.push(`${f.name}: ${v.error}`);
      return v.valid;
    });
    setBulkFiles((cur) => [...cur, ...good.filter((f) => !cur.some((c) => c.name === f.name && c.size === f.size))]);
    setFileError(bad.length ? `${bad.length} file(s) skipped — ${bad.join("; ")}` : null);
    if (bad.length) toast.error(`${bad.length} file(s) skipped (only PDF/DOCX up to 5 MB).`);
  };

  // Handle file drop/selection
  const handleFileChange = (file: File | { name: string; size: number; type: string }) => {
    const val = smartResumeService.validateFile(file);
    if (!val.valid) {
      setFileError(val.error ?? "Invalid file");
      setSelectedFile(null);
      toast.error(val.error);
      return;
    }

    setFileError(null);
    setSelectedFile(file);
    setParseError(null);
    setDuplicateMatch(null);
    setMatchResult(null);
    setSavedCandidateId(null);
    setAuditCorrections([]);
  };

  // Trigger simulated parsing
  const [precheckDuplicate, setPrecheckDuplicate] = useState(false);
  const startParsing = async (
    fileToParse = selectedFile,
    presetId?: string,
    simulateFailure = false,
    allowPhoneMatch = false
  ) => {
    if (!fileToParse) {
      toast.error("Please upload a file first");
      return;
    }

    setIsParsing(true);
    setParseProgress(20);
    setParsingStep("Validating file integrity & scanning document structure...");
    setParseError(null);

    setTimeout(() => {
      setParseProgress(45);
      setParsingStep("Extracting contact coordinates, job titles, and experience...");
    }, 500);

    setTimeout(() => {
      setParseProgress(75);
      setParsingStep("Parsing employment history, technical competencies, and education...");
    }, 1100);

    setTimeout(async () => {
      setParseProgress(95);
      setParsingStep("Validating structured schema with Zod & evaluating field confidence...");

      const res = await smartResumeService.parseResume(fileToParse, presetId, simulateFailure, { allowPhoneMatch });
      setIsParsing(false);

      if (res.duplicate) {
        // stopped by the pre-AI duplicate check (email / mobile / identical file found in the resume text)
        setParseError(res.error ?? "Duplicate resume");
        setDuplicateMatch(res.duplicate);
        setPrecheckDuplicate(true);
        setShowDuplicateDialog(true);
        toast.error(res.error ?? "Duplicate resume");
        return;
      }
      if (!res.success || !res.data) {
        setParseError(res.error ?? "Extraction failed");
        toast.error("AI parsing failed: " + (res.error ?? ""));
        return;
      }

      setOriginalExtraction(JSON.parse(JSON.stringify(res.data)));
      setFormData(res.data);
      setParseProgress(100);
      toast.success("Resume parsed successfully!");

      // Check for duplicate candidate
      const dup = await smartResumeService.checkDuplicateCandidate(res.data).catch(() => null);
      if (dup && dup.blocking !== "never") {
        setDuplicateMatch(dup);
        setShowDuplicateDialog(true);
      }
    }, 1600);
  };

  // Track HR corrections on extracted fields
  const handleFieldChange = (field: keyof ExtractedResume, fieldLabel: string, value: any) => {
    if (!formData) return;

    const origVal = (originalExtraction as any)?.[field];
    const origStr = typeof origVal === "object" ? JSON.stringify(origVal) : String(origVal ?? "");
    const newStr = typeof value === "object" ? JSON.stringify(value) : String(value ?? "");

    setFormData({
      ...formData,
      [field]: value,
    });

    if (origStr !== newStr) {
      // Add or update correction record
      setAuditCorrections((prev) => {
        const filtered = prev.filter((c) => c.field !== field);
        return [
          ...filtered,
          {
            id: `aud-${Date.now()}-${field}`,
            field: String(field),
            fieldLabel,
            originalValue: origStr,
            correctedValue: newStr,
            correctedBy: `${actorName()} (HR)`,
            correctedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          },
        ];
      });
    }
  };

  // Add / remove skills
  const addSkill = () => {
    if (!newSkillInput.trim() || !formData) return;
    if (formData.skills.includes(newSkillInput.trim())) return;
    const updated = [...formData.skills, newSkillInput.trim()];
    handleFieldChange("skills", "Technical Skills", updated);
    setNewSkillInput("");
  };

  const removeSkill = (skill: string) => {
    if (!formData) return;
    const updated = formData.skills.filter((s) => s !== skill);
    handleFieldChange("skills", "Technical Skills", updated);
  };

  // Confirm and Save candidate (Standard Mode)
  const handleConfirmAndMatch = async () => {
    if (!formData || !currentJob) return;

    setIsMatching(true);
    try {
      const storedFile = await smartResumeService.storeResume(selectedFile!);
      if (storedFile.storageError) toast.error(`The original file couldn't be stored (${storedFile.storageError}). Saving the candidate without it.`);
      // Saved to PostgreSQL at stage "Applied". No match score is recorded until real resume matching exists.
      const cand = await smartResumeService.saveCandidateAndApplication(formData, currentJob.id, auditCorrections, true, storedFile, { confirmNotDuplicate });
      setSavedCandidateId(cand.id);
      // Score the resume against the job on the server (configured rules, 70% threshold).
      const sc = await screenNewApplication(cand.id, currentJob.id);
      if (sc.ok) {
        setMatchResult(sc.match);
        toast.success(`${cand.name} saved · match ${sc.match.score}% → ${sc.stage}`);
      } else {
        setMatchResult(null);
        toast.error(`${cand.name} was saved, but screening failed: ${sc.error}`);
      }
    } catch (e) {
      if (e instanceof DuplicateCandidateError && e.duplicates[0]) {
        setDuplicateMatch(toDuplicateRecord(e.duplicates[0]));
        setShowDuplicateDialog(true);
      } else toast.error(errorMessage(e));
    } finally {
      setIsMatching(false);
    }
  };

  const addExistingToJob = async () => {
    if (!duplicateMatch || !currentJob) return;
    const r = await candidateActions.assignToJob(duplicateMatch.candidateId, currentJob.id);
    if (!r.ok) return toast.error(r.error);
    setShowDuplicateDialog(false);
    toast.success(`Added ${duplicateMatch.name} to ${currentJob.title} — no duplicate profile created.`);
    router.push(`/hr/candidates/${duplicateMatch.candidateId}?app=${r.value.id}`);
  };

  // Handle Quick Upload Mode
  const handleQuickUploadSubmit = () => {
    if (!bulkFiles.length || !currentJob) {
      toast.error("Select one or more resumes and an active job opening.");
      return;
    }
    bulkFiles.forEach((f) => smartResumeService.createQuickUploadJob(currentJob.id, f));
    toast.success(`Queued ${bulkFiles.length} resume(s) for ${currentJob.title} — they are processed two at a time.`);
    setBulkFiles([]);
    setFileError(null);
  };

  // Helper for confidence badge styling
  const renderConfidence = (score: number | undefined) => {
    if (score === undefined) return null;
    const pct = Math.round(score * 100);
    if (pct >= 90) {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-success/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-success">
          <CheckCircle2 className="size-3" /> {pct}% Confident
        </span>
      );
    }
    if (pct >= 70) {
      return (
        <span className="inline-flex items-center gap-1 rounded bg-warning/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-warning-foreground">
          <AlertTriangle className="size-3" /> {pct}% Medium
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-destructive">
        <AlertTriangle className="size-3" /> {pct}% Low - Verify
      </span>
    );
  };

  return (
    <div className="space-y-6">
      <Link
        href="/hr/candidates"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Back to Candidates
      </Link>

      <PageHeader
        title="Smart Resume Upload"
        description="Automated AI resume parsing, candidate duplicate protection, and structured job-fit scoring."
        actions={
          <div className="flex rounded-lg border bg-card p-1">
            <button
              onClick={() => setUploadMode("standard")}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition",
                uploadMode === "standard"
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Edit3 className="size-3.5" /> Standard (Interactive Review)
            </button>
            <button
              onClick={() => setUploadMode("quick")}
              className={cn(
                "flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition",
                uploadMode === "quick"
                  ? "bg-primary text-primary-foreground shadow"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              <Zap className="size-3.5" /> Quick Upload (Background Mode)
            </button>
          </div>
        }
      />

      {/* Target Job Opening Card */}
      <Panel
        title="1. Select Target Job Opening"
        action={
          <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground">
            {activeJobs.length} Active Openings
          </span>
        }
      >
        <div className="grid gap-4 md:grid-cols-[300px_1fr]">
          <Field label="Active Job Role">
            <FilterSelect
              value={selectedJobId}
              onChange={(val) => {
                setSelectedJobId(val);
                setMatchResult(null);
                setSavedCandidateId(null);
              }}
              options={activeJobs.map((j) => ({
                value: j.id,
                label: `${j.title} (${j.department})`,
              }))}
            />
          </Field>

          {currentJob && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/30 p-3 text-xs">
              <div>
                <p className="font-semibold text-foreground">{currentJob.title}</p>
                <p className="text-muted-foreground">
                  {currentJob.department} · {currentJob.location}
                </p>
              </div>
              <div className="ml-auto flex flex-wrap gap-2">
                <span className="rounded bg-card px-2 py-1 font-medium border">
                  Req. Exp: {currentJob.experience}
                </span>
                <span className="rounded bg-card px-2 py-1 font-medium border">
                  Vacancies: {currentJob.vacancies}
                </span>
                <span className="rounded bg-card px-2 py-1 font-medium border text-success">
                  {currentJob.salary}
                </span>
              </div>
            </div>
          )}
        </div>
      </Panel>

      {/* Upload Zone & Samples */}
      <Panel
        title={uploadMode === "standard" ? "2. Upload Candidate Resume" : "2. Instant Batch / Quick Upload"}
        action={
          <span className="text-xs text-muted-foreground">Supported: PDF, DOCX (max 5 MB{uploadMode === "quick" ? " each, multiple files" : ""})</span>
        }
      >
        <div className="space-y-4">
          {/* Drag & Drop File Box */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              if (uploadMode === "quick") return addBulkFiles(e.dataTransfer.files);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFileChange(f);
            }}
            className={cn(
              "flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition",
              selectedFile
                ? "border-primary/50 bg-primary/5"
                : "border-border hover:border-primary/40 hover:bg-muted/30"
            )}
          >
            {uploadMode === "quick" && bulkFiles.length > 0 ? (
              <div className="w-full max-w-xl space-y-3">
                <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border bg-card text-left text-sm">
                  {bulkFiles.map((f, i) => (
                    <li key={`${f.name}-${f.size}`} className="flex items-center gap-2 px-3 py-2">
                      <FileText className="size-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1 truncate">{f.name}</span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{(f.size / 1024).toFixed(0)} KB</span>
                      <button type="button" onClick={() => setBulkFiles(bulkFiles.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`} className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground">
                        <X className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="flex flex-wrap justify-center gap-2">
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium shadow-xs hover:bg-muted">
                    <UploadCloud className="size-4" /> Add more
                    <input type="file" multiple accept=".pdf,.docx,.doc" className="sr-only" onChange={(e) => (addBulkFiles(e.target.files), (e.target.value = ""))} />
                  </label>
                  <Button size="sm" variant="outline" onClick={() => setBulkFiles([])}>
                    Clear
                  </Button>
                  <Button size="sm" onClick={handleQuickUploadSubmit}>
                    <Zap className="size-4" /> Upload & queue {bulkFiles.length} resume{bulkFiles.length === 1 ? "" : "s"}
                  </Button>
                </div>
              </div>
            ) : selectedFile && uploadMode === "standard" ? (
              <div className="flex flex-col items-center gap-3">
                <div className="grid size-12 place-items-center rounded-xl bg-ai text-primary-foreground shadow-glow">
                  <FileText className="size-6" />
                </div>
                <div>
                  <p className="font-medium text-foreground">{selectedFile.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {(selectedFile.size / (1024 * 1024)).toFixed(2)} MB · Ready for AI ingestion
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSelectedFile(null);
                      setFormData(null);
                    }}
                  >
                    Change File
                  </Button>
                  {uploadMode === "standard" ? (
                    <Button
                      size="sm"
                      onClick={() => startParsing(selectedFile)}
                      disabled={isParsing}
                    >
                      {isParsing ? (
                        <>
                          <RefreshCw className="size-4 animate-spin" /> Parsing...
                        </>
                      ) : (
                        <>
                          <Sparkles className="size-4" /> Start AI Extraction
                        </>
                      )}
                    </Button>
                  ) : (
                    <Button size="sm" onClick={handleQuickUploadSubmit}>
                      <Zap className="size-4" /> Upload & Queue in Background
                    </Button>
                  )}
                </div>
              </div>
            ) : (
              <label className="flex cursor-pointer flex-col items-center gap-2">
                <div className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
                  <UploadCloud className="size-6" />
                </div>
                <span className="text-sm font-semibold">
                  {uploadMode === "quick" ? "Click to select resumes or drag and drop several files" : "Click to upload or drag and drop"}
                </span>
                <span className="text-xs text-muted-foreground">
                  {uploadMode === "quick" ? "Select multiple PDF or DOCX files (max 5 MB each)" : "Supports PDF or DOCX format (maximum file size 5 MB)"}
                </span>
                <input
                  type="file"
                  accept=".pdf,.docx,.doc"
                  multiple={uploadMode === "quick"}
                  className="sr-only"
                  onChange={(e) => {
                    if (uploadMode === "quick") addBulkFiles(e.target.files);
                    else {
                      const f = e.target.files?.[0];
                      if (f) handleFileChange(f);
                    }
                    e.target.value = ""; // allow picking the same file(s) again
                  }}
                />
              </label>
            )}
          </div>

          {fileError && (
            <p className="flex items-center gap-1.5 text-xs text-destructive">
              <AlertTriangle className="size-4" /> {fileError}
            </p>
          )}

          {/* Real-time Parsing Progress */}
          {isParsing && (
            <div className="space-y-2 rounded-lg border bg-card p-4 shadow-sm animate-in fade-in">
              <div className="flex justify-between text-xs font-medium">
                <span className="flex items-center gap-2 text-primary">
                  <Sparkles className="size-3.5 animate-spin" /> {parsingStep}
                </span>
                <span className="font-mono">{parseProgress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full bg-ai transition-all duration-300"
                  style={{ width: `${parseProgress}%` }}
                />
              </div>
            </div>
          )}

          {/* Parsing Failure State */}
          {parseError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive space-y-2">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertTriangle className="size-4" /> AI Extraction Alert
              </p>
              <p>{parseError}</p>
              <div className="flex gap-2 pt-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => startParsing(selectedFile)}
                >
                  Retry Extraction
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const blank = ExtractedResumeSchema.parse({ flags: ["Entered manually — extraction failed."] });
                    setOriginalExtraction(blank);
                    setFormData(blank);
                    setParseError(null);
                  }}
                >
                  Switch to Manual Entry
                </Button>
              </div>
            </div>
          )}
        </div>
      </Panel>

      {/* QUICK UPLOAD QUEUE VIEW (If Quick Mode is active) */}
      {uploadMode === "quick" && (
        <Panel
          title="Background Quick Upload Queue"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => setQuickQueue([...smartResumeService.getQuickUploadQueue()])}
            >
              <RefreshCw className="size-3.5" /> Refresh
            </Button>
          }
        >
          <div className="space-y-3">
            <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs flex items-start gap-2 text-foreground">
              <Info className="size-4 text-warning shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Quick Upload Verification Policy</p>
                <p className="text-muted-foreground mt-0.5">
                  Candidates processed in Quick Mode are marked as <b>Unverified</b> in the system until HR reviews and confirms the AI-extracted fields to prevent silent inaccuracies.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border bg-card">
              <table className="w-full text-xs">
                <thead className="border-b bg-muted/50 text-left text-muted-foreground">
                  <tr>
                    <th className="p-3">Job ID</th>
                    <th className="p-3">File Name</th>
                    <th className="p-3">Candidate</th>
                    <th className="p-3">Extraction</th>
                    <th className="p-3">AI Matching</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {quickQueue.map((q) => (
                    <tr key={q.id} className="hover:bg-muted/30">
                      <td className="p-3 font-mono font-medium">{q.jobId}</td>
                      <td className="p-3 font-medium">{q.fileName}</td>
                      <td className="p-3">
                        {q.candidateName ? (
                          <span className="font-semibold">{q.candidateName}</span>
                        ) : (
                          <span className="text-muted-foreground">Detecting...</span>
                        )}
                      </td>
                      <td className="p-3">
                        {q.extractionStatus === "completed" ? (
                          <span className="text-success font-medium flex items-center gap-1">
                            <CheckCircle2 className="size-3" /> Extracted
                          </span>
                        ) : q.extractionStatus === "failed" ? (
                          <span className="text-destructive font-medium">Failed</span>
                        ) : q.extractionStatus === "pending" ? (
                          <span className="text-muted-foreground">Waiting…</span>
                        ) : (
                          <div className="w-24">
                            <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
                              <div
                                className="h-full bg-ai animate-pulse"
                                style={{ width: `${q.extractionProgress}%` }}
                              />
                            </div>
                            <span className="text-[10px] text-muted-foreground font-mono">
                              {q.extractionProgress}%
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="p-3">
                        {q.matchingStatus === "completed" ? (
                          <span className="font-mono font-semibold text-primary">
                            {q.matchScore}% Match
                          </span>
                        ) : (
                          <span className="text-muted-foreground">Pending</span>
                        )}
                      </td>
                      <td className="p-3" title={q.errorMessage}>
                        {q.errorMessage && <p className="mb-1 max-w-56 text-[10px] leading-snug text-destructive">{q.errorMessage}</p>}
                        {q.verifiedByHr ? (
                          <span className="rounded-full bg-success/10 text-success px-2 py-0.5 text-[10px] font-medium border border-success/30">
                            Verified
                          </span>
                        ) : (
                          <span className="rounded-full bg-warning/15 text-warning-foreground px-2 py-0.5 text-[10px] font-medium border border-warning/40">
                            Unverified AI
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        {q.candidateId ? (
                          <div className="flex justify-end gap-1.5">
                            {q.matchingStatus === "failed" && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  const r = smartResumeService.retryQuickUploadJob(q.id);
                                  if (r.ok) toast(`Re-running screening for ${q.candidateName ?? q.fileName}…`);
                                  else toast.error(r.error);
                                }}
                              >
                                <RefreshCw className="size-3" /> Retry
                              </Button>
                            )}
                            <Button size="sm" variant="outline" asChild>
                              <Link href={`/hr/candidates/${q.candidateId}`}>
                                Open Profile <ExternalLink className="size-3 ml-1" />
                              </Link>
                            </Button>
                          </div>
                        ) :q.extractionStatus === "failed" || q.matchingStatus === "failed" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              const r = smartResumeService.retryQuickUploadJob(q.id);
                              if (r.ok) toast(`Retrying ${q.fileName}…`);
                              else toast.error(r.error);
                            }}
                          >
                            <RefreshCw className="size-3" /> Retry
                          </Button>
                        ) : (
                          <span className="text-muted-foreground text-[11px]">Processing...</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Panel>
      )}

      {/* STANDARD MODE: EDITABLE REVIEW & AUDIT HISTORY */}
      {uploadMode === "standard" && formData && (
        <div className="space-y-6">
          {/* Missing / Uncertain Fields Flag */}
          {formData.flags.length > 0 && (
            <div className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-xs">
              <p className="font-semibold flex items-center gap-1.5 text-foreground">
                <AlertTriangle className="size-4 text-warning" /> Flagged Missing / Uncertain Details:
              </p>
              <ul className="mt-2 list-disc pl-5 space-y-1 text-muted-foreground">
                {formData.flags.map((flag, i) => (
                  <li key={i}>{flag}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Duplicate Candidate Warning Banner */}
          {duplicateMatch && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-xs space-y-2 animate-in fade-in">
              <div className="flex items-center justify-between">
                <p className="font-semibold text-destructive flex items-center gap-1.5 text-sm">
                  <ShieldAlert className="size-4" /> Potential Duplicate Candidate Detected!
                </p>
                <Button size="sm" variant="outline" onClick={() => setShowDuplicateDialog(true)}>
                  Compare with Existing Record
                </Button>
              </div>
              <p className="text-muted-foreground">
                An existing candidate record (<b>{duplicateMatch.name}</b>, ID: {duplicateMatch.candidateId}) was found with matching {duplicateMatch.matchType.replace("_", " ")} ({duplicateMatch.email}).
              </p>
            </div>
          )}

          {/* Form Tabs */}
          <Panel
            title="3. Review & Edit Extracted Candidate Profile"
            action={
              <div className="flex items-center gap-2">
                {auditCorrections.length > 0 && (
                  <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
                    {auditCorrections.length} Manual Edit{auditCorrections.length > 1 ? "s" : ""}
                  </span>
                )}
              </div>
            }
          >
            <Tabs defaultValue="basic" className="w-full">
              <TabsList className="mb-4">
                <TabsTrigger value="basic">Basic & Contact</TabsTrigger>
                <TabsTrigger value="skills">Technical Skills ({formData.skills.length})</TabsTrigger>
                <TabsTrigger value="history">Work History ({formData.workHistory.length})</TabsTrigger>
                <TabsTrigger value="education">Education & Certs</TabsTrigger>
                <TabsTrigger value="projects">Projects ({formData.projects.length})</TabsTrigger>
                <TabsTrigger value="audit">
                  Audit History ({auditCorrections.length})
                </TabsTrigger>
              </TabsList>

              {/* Tab: Basic & Contact */}
              <TabsContent value="basic" className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="Full Name"
                    className="relative"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-muted-foreground">Candidate Identity</span>
                      {renderConfidence(formData.confidenceScores.fullName)}
                    </div>
                    <Input
                      value={formData.fullName}
                      onChange={(e) => handleFieldChange("fullName", "Full Name", e.target.value)}
                    />
                  </Field>

                  <Field label="Email Address">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-muted-foreground">Primary Contact</span>
                      {renderConfidence(formData.confidenceScores.email)}
                    </div>
                    <Input
                      type="email"
                      value={formData.email}
                      onChange={(e) => handleFieldChange("email", "Email Address", e.target.value)}
                    />
                  </Field>

                  <Field label="Phone Number">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-muted-foreground">Mobile Contact</span>
                      {renderConfidence(formData.confidenceScores.phone)}
                    </div>
                    <Input
                      value={formData.phone}
                      onChange={(e) => handleFieldChange("phone", "Phone Number", e.target.value)}
                    />
                  </Field>

                  <Field label="Current Location">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-muted-foreground">Base City</span>
                      {renderConfidence(formData.confidenceScores.location)}
                    </div>
                    <Input
                      value={formData.location}
                      onChange={(e) => handleFieldChange("location", "Current Location", e.target.value)}
                    />
                  </Field>

                  <Field label="Current / Recent Job Title">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-muted-foreground">Role Seniority</span>
                      {renderConfidence(formData.confidenceScores.currentTitle)}
                    </div>
                    <Input
                      value={formData.currentTitle}
                      onChange={(e) => handleFieldChange("currentTitle", "Current Title", e.target.value)}
                    />
                  </Field>

                  <Field label="Total Years of Experience">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-muted-foreground">Professional Exp</span>
                      {renderConfidence(formData.confidenceScores.experienceYears)}
                    </div>
                    <Input
                      type="number"
                      step="0.5"
                      value={formData.experienceYears}
                      onChange={(e) =>
                        handleFieldChange(
                          "experienceYears",
                          "Total Experience",
                          parseFloat(e.target.value) || 0
                        )
                      }
                    />
                  </Field>

                  <Field label="Professional Summary" className="sm:col-span-2">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs text-muted-foreground">Resume Overview</span>
                      {renderConfidence(formData.confidenceScores.summary)}
                    </div>
                    <Textarea
                      rows={3}
                      value={formData.summary}
                      onChange={(e) => handleFieldChange("summary", "Summary", e.target.value)}
                    />
                  </Field>
                </div>
              </TabsContent>

              {/* Tab: Technical Skills */}
              <TabsContent value="skills" className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-muted-foreground">
                    Extracted competencies used for AI job matching. Click to remove or add missing skills.
                  </p>
                  {renderConfidence(formData.confidenceScores.skills)}
                </div>

                <div className="flex flex-wrap gap-2 rounded-lg border bg-muted/20 p-4">
                  {formData.skills.map((skill) => (
                    <span
                      key={skill}
                      className="inline-flex items-center gap-1.5 rounded-md border bg-card px-2.5 py-1 text-xs font-medium text-foreground shadow-sm"
                    >
                      {skill}
                      <button
                        type="button"
                        onClick={() => removeSkill(skill)}
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${skill}`}
                      >
                        <X className="size-3" />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex gap-2 max-w-md">
                  <Input
                    placeholder="Add a new skill (e.g. Next.js, Docker)..."
                    value={newSkillInput}
                    onChange={(e) => setNewSkillInput(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), addSkill())}
                  />
                  <Button type="button" onClick={addSkill}>
                    <Plus className="size-4" /> Add
                  </Button>
                </div>
              </TabsContent>

              {/* Tab: Work History */}
              <TabsContent value="history" className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-muted-foreground">Previous employment positions parsed from resume.</p>
                  {renderConfidence(formData.confidenceScores.workHistory)}
                </div>

                <div className="space-y-3">
                  {formData.workHistory.map((exp, idx) => (
                    <div key={exp.id} className="rounded-lg border bg-card p-4 space-y-2 shadow-sm">
                      <div className="grid gap-3 sm:grid-cols-3">
                        <Field label="Company">
                          <Input
                            value={exp.company}
                            onChange={(e) => {
                              const updated = [...formData.workHistory];
                              updated[idx].company = e.target.value;
                              handleFieldChange("workHistory", `Company (${exp.role})`, updated);
                            }}
                          />
                        </Field>
                        <Field label="Role Title">
                          <Input
                            value={exp.role}
                            onChange={(e) => {
                              const updated = [...formData.workHistory];
                              updated[idx].role = e.target.value;
                              handleFieldChange("workHistory", `Role (${exp.company})`, updated);
                            }}
                          />
                        </Field>
                        <Field label="Duration">
                          <Input
                            value={exp.duration}
                            onChange={(e) => {
                              const updated = [...formData.workHistory];
                              updated[idx].duration = e.target.value;
                              handleFieldChange("workHistory", `Duration (${exp.company})`, updated);
                            }}
                          />
                        </Field>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-muted-foreground mb-1">Key Responsibilities / Highlights:</p>
                        <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-1">
                          {exp.highlights.map((h, hIdx) => (
                            <li key={hIdx}>{h}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ))}
                </div>
              </TabsContent>

              {/* Tab: Education & Certifications */}
              <TabsContent value="education" className="space-y-6">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Education Credentials
                    </p>
                    {renderConfidence(formData.confidenceScores.education)}
                  </div>
                  <div className="space-y-2">
                    {formData.education.map((edu, idx) => (
                      <div key={edu.id} className="grid gap-3 rounded-lg border bg-card p-3 sm:grid-cols-3">
                        <Field label="Degree">
                          <Input
                            value={edu.degree}
                            onChange={(e) => {
                              const updated = [...formData.education];
                              updated[idx].degree = e.target.value;
                              handleFieldChange("education", "Degree", updated);
                            }}
                          />
                        </Field>
                        <Field label="Institution">
                          <Input
                            value={edu.institution}
                            onChange={(e) => {
                              const updated = [...formData.education];
                              updated[idx].institution = e.target.value;
                              handleFieldChange("education", "Institution", updated);
                            }}
                          />
                        </Field>
                        <Field label="Year">
                          <Input
                            value={edu.year}
                            onChange={(e) => {
                              const updated = [...formData.education];
                              updated[idx].year = e.target.value;
                              handleFieldChange("education", "Graduation Year", updated);
                            }}
                          />
                        </Field>
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Certifications & Badges
                    </p>
                    {renderConfidence(formData.confidenceScores.certifications)}
                  </div>
                  {formData.certifications.length > 0 ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {formData.certifications.map((cert) => (
                        <div key={cert.id} className="rounded-lg border bg-card p-3 text-xs">
                          <p className="font-semibold text-foreground">{cert.name}</p>
                          <p className="text-muted-foreground">
                            {cert.issuer} {cert.year ? `· ${cert.year}` : ""}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground italic">No formal certifications detected.</p>
                  )}
                </div>
              </TabsContent>

              {/* Tab: Projects */}
              <TabsContent value="projects" className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-muted-foreground">Highlighted project portfolio.</p>
                  {renderConfidence(formData.confidenceScores.projects)}
                </div>
                {formData.projects.length > 0 ? (
                  formData.projects.map((proj) => (
                    <div key={proj.id} className="rounded-lg border bg-card p-4 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <p className="font-semibold text-foreground text-sm">{proj.title}</p>
                        {proj.link && (
                          <a
                            href={proj.link}
                            target="_blank"
                            rel="noreferrer"
                            className="text-primary hover:underline flex items-center gap-1"
                          >
                            Link <ExternalLink className="size-3" />
                          </a>
                        )}
                      </div>
                      <p className="text-muted-foreground">{proj.description}</p>
                      <div className="flex flex-wrap gap-1 pt-1">
                        {proj.technologies.map((t) => (
                          <span key={t} className="rounded bg-muted px-1.5 py-0.5 text-[10px]">
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-muted-foreground italic">No explicit projects section found.</p>
                )}
              </TabsContent>

              {/* Tab: Audit Corrections History */}
              <TabsContent value="audit" className="space-y-3">
                <div className="rounded-lg border bg-card p-4">
                  <h4 className="text-sm font-semibold mb-2">Audit History of HR Corrections</h4>
                  {auditCorrections.length > 0 ? (
                    <div className="space-y-2">
                      {auditCorrections.map((aud) => (
                        <div
                          key={aud.id}
                          className="flex items-center justify-between rounded border p-2.5 text-xs"
                        >
                          <div>
                            <span className="font-semibold">{aud.fieldLabel}</span>:{" "}
                            <span className="line-through text-muted-foreground">{aud.originalValue}</span>{" "}
                            → <span className="font-semibold text-primary">{aud.correctedValue}</span>
                          </div>
                          <span className="text-[11px] text-muted-foreground">
                            {aud.correctedBy} at {aud.correctedAt}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      No fields modified. Extracted data matches original AI parser inference.
                    </p>
                  )}
                </div>
              </TabsContent>
            </Tabs>

            {/* Confirmation & Match Trigger Action */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <div className="text-xs text-muted-foreground">
                Target Opening: <b>{currentJob.title}</b> ({currentJob.department})
              </div>
              <div className="flex gap-2">
                <Button
                  size="default"
                  onClick={handleConfirmAndMatch}
                  disabled={isMatching}
                  className="bg-primary hover:bg-primary/90"
                >
                  {isMatching ? (
                    <>
                      <RefreshCw className="size-4 animate-spin" /> Saving…
                    </>
                  ) : (
                    <>
                      <Sparkles className="size-4" /> Save candidate
                    </>
                  )}
                </Button>
              </div>
            </div>
          </Panel>

          {savedCandidateId && !matchResult && (
            <div className="flex flex-col gap-3 rounded-xl border border-info/30 bg-info/5 p-5 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold">Candidate saved · resume screening didn&apos;t run</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  No score was recorded. Run screening again from the profile, or move the application manually with a reason.
                </p>
              </div>
              <Button asChild size="sm">
                <Link href={`/hr/candidates/${savedCandidateId}`}>Open profile</Link>
              </Button>
            </div>
          )}

          {/* AI JOB MATCHING RESULTS & ROUND 2 APPROVAL CARD */}
          {matchResult && (
            <div className="rounded-xl border bg-card p-6 shadow-glow space-y-6 animate-in fade-in duration-300">
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between border-b pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-ai text-primary-foreground px-2.5 py-0.5 text-xs font-semibold">
                      AI Job Match Analysis
                    </span>
                    <span className="text-xs text-muted-foreground font-mono">
                      Evaluated on {matchResult.evaluatedAt}
                    </span>
                  </div>
                  <h3 className="mt-2 text-xl font-bold">
                    {formData.fullName} ↔ {currentJob.title}
                  </h3>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p
                      className={cn(
                        "font-mono text-3xl font-bold",
                        matchResult.score >= 70 ? "text-ai" : matchResult.score >= 50 ? "text-warning" : "text-destructive"
                      )}
                    >
                      {matchResult.score}%
                    </p>
                    <p className="text-[11px] text-muted-foreground">Composite Match Score</p>
                  </div>
                </div>
              </div>

              {/* Round 2 Eligibility Banner */}
              <div
                className={cn(
                  "rounded-xl border p-4 text-xs space-y-2",
                  matchResult.eligibleForRound2
                    ? "border-success/40 bg-success/10 text-success"
                    : "border-warning/40 bg-warning/10 text-foreground"
                )}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {matchResult.eligibleForRound2 ? (
                      <CheckCircle2 className="size-5 text-success" />
                    ) : (
                      <AlertTriangle className="size-5 text-warning" />
                    )}
                    <span className="font-bold text-sm">
                      {matchResult.eligibleForRound2
                        ? "Eligible for assessment (score ≥ 70%) — moved to Assessment automatically"
                        : "Below the 70% screening threshold — rejected automatically"}
                    </span>
                  </div>

                  {savedCandidateId && (
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/hr/candidates/${savedCandidateId}`}>Open profile</Link>
                    </Button>
                  )}
                </div>
                <p className="text-muted-foreground">
                  {matchResult.eligibleForRound2
                    ? `With a match rating of ${matchResult.score}%, the applicant meets the screening threshold. Send the assessment invitation from the candidate profile.`
                    : `Match score of ${matchResult.score}% is below 70%. The rejection reason is recorded; HR can override from the profile.`}
                </p>
              </div>

              {/* Matched vs Missing Skills */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="rounded-lg border bg-muted/20 p-4 space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-success flex items-center gap-1.5">
                    <CheckCircle2 className="size-4" /> Matched Required Competencies (
                    {matchResult.matchedSkills.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {matchResult.matchedSkills.map((s) => (
                      <span
                        key={s}
                        className="rounded-md border border-success/30 bg-success/10 px-2 py-0.5 text-xs font-medium text-success"
                      >
                        ✓ {s}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="rounded-lg border bg-muted/20 p-4 space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-warning flex items-center gap-1.5">
                    <AlertTriangle className="size-4" /> Missing / Unverified Skills (
                    {matchResult.missingRequirements.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {matchResult.missingRequirements.length > 0 ? (
                      matchResult.missingRequirements.map((s) => (
                        <span
                          key={s}
                          className="rounded-md border border-warning/40 bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning-foreground"
                        >
                          ✕ {s}
                        </span>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground italic">None! All target skills found.</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Supporting Resume Evidence Citations */}
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Supporting Resume Evidence (Snippets from Original Document)
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {matchResult.evidenceSnippets.map((ev, i) => (
                    <div key={i} className="rounded-lg border bg-card p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-primary">{ev.requirement}</span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          {ev.sourceSection}
                        </span>
                      </div>
                      <p className="text-muted-foreground italic font-serif">"{ev.snippet}"</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Navigation button */}
              {savedCandidateId && (
                <div className="flex justify-end pt-2">
                  <Button asChild size="default">
                    <Link href={`/hr/candidates/${savedCandidateId}`}>
                      Open Full Candidate Profile <ArrowRight className="size-4 ml-1.5" />
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* DUPLICATE CANDIDATE COMPARISON MODAL */}
      <Dialog open={showDuplicateDialog} onOpenChange={setShowDuplicateDialog}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <ShieldAlert className="size-5" /> Existing Candidate Match Detected
            </DialogTitle>
          </DialogHeader>

          {duplicateMatch && (
            <div className="space-y-4 text-xs">
              <p className="text-muted-foreground">
                An existing candidate shares this {duplicateMatch.matchType === "exact_email" ? "email address" : duplicateMatch.matchType === "exact_phone" ? "phone number" : duplicateMatch.matchType === "linkedin" ? "LinkedIn profile" : "name"}.
                {duplicateMatch.blocking === "always" ? " A second profile with the same email can't be created." : ""}
              </p>

              <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/40 p-3">
                <div className="space-y-1">
                  <p className="font-semibold text-foreground">Existing Profile</p>
                  <p className="text-muted-foreground">ID: {duplicateMatch.candidateId}</p>
                  <p className="font-medium text-foreground">{duplicateMatch.name}</p>
                  <p className="text-muted-foreground">{duplicateMatch.email}</p>
                  <p className="text-muted-foreground">Stage: {duplicateMatch.existingStage}</p>
                </div>

                <div className="space-y-1 border-l pl-3">
                  <p className="font-semibold text-primary">New Upload Resume</p>
                  <p className="text-muted-foreground">Incoming File: {selectedFile?.name}</p>
                  <p className="font-medium text-foreground">{formData?.fullName}</p>
                  <p className="text-muted-foreground">{formData?.email}</p>
                  <p className="text-muted-foreground">Target: {currentJob?.title}</p>
                </div>
              </div>

              <div className="rounded border border-warning/30 bg-warning/10 p-2.5 text-warning-foreground">
                <b>Recommended:</b> if this is the same person, add the existing candidate to this job. Their history and notes are kept and no duplicate profile is created.
              </div>
            </div>
          )}

          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setShowDuplicateDialog(false);
                setSelectedFile(null);
                setFormData(null);
              }}
            >
              Cancel Upload
            </Button>
            {duplicateMatch && (
              <Button variant="secondary" asChild>
                <Link href={`/hr/candidates/${duplicateMatch.candidateId}`}>View existing profile</Link>
              </Button>
            )}
            {duplicateMatch && duplicateMatch.blocking !== "always" && (
              <Button
                variant="outline"
                onClick={() => {
                  setConfirmNotDuplicate(true);
                  setShowDuplicateDialog(false);
                  if (precheckDuplicate && selectedFile) {
                    // only the mobile number matched: extract now, the save still records the override
                    setPrecheckDuplicate(false);
                    setParseError(null);
                    toast("Marked as a different person — extracting the resume now.");
                    void startParsing(selectedFile, undefined, false, true);
                  } else toast("Marked as a different person — review the details and save.");
                }}
              >
                Different person
              </Button>
            )}
            <Button disabled={!!duplicateMatch?.applications?.some((a) => a.jobId === currentJob?.id)} onClick={addExistingToJob}>
              {duplicateMatch?.applications?.some((a) => a.jobId === currentJob?.id) ? "Already applied to this job" : "Add existing candidate to this job"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
