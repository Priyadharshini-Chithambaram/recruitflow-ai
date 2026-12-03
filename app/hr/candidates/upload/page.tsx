"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  FileText,
  UploadCloud,
  RefreshCw,
  X,
  Zap,
  Info,
  ExternalLink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FilterSelect, PageHeader, Panel } from "@/components/ui-kit";
import { jobService } from "@/lib/mock/services";
import { smartResumeService } from "@/lib/smart-resume/service";
import type { QuickUploadJob } from "@/lib/smart-resume/types";
import { cn } from "@/lib/utils";

export default function SmartResumeUploadPage() {
  const activeJobs = jobService.list().filter((j) => j.status === "Active");
  const [selectedJobId, setSelectedJobId] = useState(activeJobs[0]?.id ?? "J-101");
  const currentJob = activeJobs.find((j) => j.id === selectedJobId) ?? activeJobs[0];

  const [fileError, setFileError] = useState<string | null>(null);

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
              onChange={(val) => setSelectedJobId(val)}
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

      {/* Upload Zone */}
      <Panel
        title="2. Instant Batch / Quick Upload"
        action={
          <span className="text-xs text-muted-foreground">Supported: PDF, DOCX (max 5 MB each, multiple files)</span>
        }
      >
        <div className="space-y-4">
          {/* Drag & Drop File Box */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              addBulkFiles(e.dataTransfer.files);
            }}
            className={cn(
              "flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-8 text-center transition",
              bulkFiles.length > 0
                ? "border-primary/50 bg-primary/5"
                : "border-border hover:border-primary/40 hover:bg-muted/30"
            )}
          >
            {bulkFiles.length > 0 ? (
              <div className="w-full max-w-xl space-y-3">
                <ul className="max-h-60 divide-y overflow-y-auto rounded-lg border bg-card text-left text-sm">
                  {bulkFiles.map((f, i) => (
                    <li key={`${f.name}-${f.size}`} className="flex items-center gap-2 px-3 py-2">
                      <FileText className="size-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1 truncate">{f.name}</span>
                      <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{(f.size / 1024).toFixed(0)} KB</span>
                      <button
                        type="button"
                        onClick={() => setBulkFiles(bulkFiles.filter((_, j) => j !== i))}
                        aria-label={`Remove ${f.name}`}
                        className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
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
            ) : (
              <label className="flex cursor-pointer flex-col items-center gap-2">
                <div className="grid size-12 place-items-center rounded-full bg-accent text-accent-foreground">
                  <UploadCloud className="size-6" />
                </div>
                <span className="text-sm font-semibold">
                  Click to select resumes or drag and drop several files
                </span>
                <span className="text-xs text-muted-foreground">
                  Select multiple PDF or DOCX files (max 5 MB each)
                </span>
                <input
                  type="file"
                  accept=".pdf,.docx,.doc"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    addBulkFiles(e.target.files);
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
        </div>
      </Panel>

      {/* QUICK UPLOAD QUEUE VIEW */}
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
                      ) : q.extractionStatus === "failed" || q.matchingStatus === "failed" ? (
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
    </div>
  );
}
