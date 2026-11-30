"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FilterSelect } from "@/components/ui-kit";
import { assessmentActions, useDb, type GenerationMode } from "@/lib/mock/store";
import { allocate } from "@/lib/mock/question-bank";
import { ASSESSMENT_PASS } from "@/lib/mock/logic";
import { COUNT_LIMITS, categoriesFor, categoryLabel, countsError, defaultCounts, normalizeCounts, totalCount, type CategoryCounts } from "@/lib/departments";
import type { Assessment, Job } from "@/lib/mock/types";
import { cn } from "@/lib/utils";

/** Counts to start from: the assessment's own, else the job's saved counts, else the department default. */
function startCounts(job: Job | undefined, assessment?: Assessment | null): CategoryCounts {
  if (!job) return {};
  if (assessment?.counts && Object.keys(assessment.counts).length) return normalizeCounts(assessment.counts, job.department);
  if (assessment) return normalizeCounts(allocate(assessment.categories, assessment.questionCount, assessment.challengeIds.length), job.department);
  if (job.assessmentCounts && Object.keys(job.assessmentCounts).length) return normalizeCounts(job.assessmentCounts, job.department);
  return defaultCounts(job.department);
}

export function AssessmentFormDialog({
  open,
  onOpenChange,
  assessment,
  defaultJobId,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  assessment?: Assessment | null;
  defaultJobId?: string;
  onSaved?: (a: Assessment | null) => void;
}) {
  const db = useDb();
  const jobs = db.jobs.filter((j) => j.status !== "Archived");
  const [f, setF] = useState({ name: "", jobId: "", duration: "60", passScore: String(ASSESSMENT_PASS) });
  const [mode, setMode] = useState<GenerationMode>("ai");
  const [counts, setCounts] = useState<CategoryCounts>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const jobId = assessment?.jobId ?? defaultJobId ?? jobs[0]?.id ?? "";
    const job = db.jobs.find((j) => j.id === jobId);
    setF({
      name: assessment?.name ?? (job ? `${job.title} Assessment` : ""),
      jobId,
      duration: String(assessment?.duration ?? 60),
      passScore: String(assessment?.passScore ?? ASSESSMENT_PASS),
    });
    setMode(assessment && !assessment.generatedBy.startsWith("AI ·") ? "bank" : "ai");
    setCounts(startCounts(job, assessment));
    setErrors({});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const job = db.jobs.find((j) => j.id === f.jobId);
  const dept = job?.department ?? "";
  const allowed = job ? categoriesFor(dept) : [];
  const normalized = job ? normalizeCounts(counts, dept) : {};
  const effective = allowed.filter((c) => (normalized[c] ?? 0) > 0);
  const total = totalCount(normalized);
  const startKey = JSON.stringify(startCounts(job, assessment));
  const structural = assessment && (assessment.jobId !== f.jobId || JSON.stringify(normalized) !== startKey);

  const save = async () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 3) e.name = "Name is required";
    if (!job) e.jobId = "Select a job";
    const msg = job ? countsError(counts, dept) : null;
    if (msg) e.cats = msg;
    if (!(Number(f.duration) >= 10 && Number(f.duration) <= 180)) e.duration = "10–180 minutes";
    if (!(Number(f.passScore) >= 1 && Number(f.passScore) <= 100)) e.passScore = "1–100%";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const input = { name: f.name.trim(), jobId: f.jobId, categories: effective, questionCount: total, counts: normalized, duration: Number(f.duration), passScore: Number(f.passScore) };
    const r = assessment ? await assessmentActions.update(assessment.id, input, { mode: structural ? mode : undefined }) : await assessmentActions.create({ ...input, mode });
    setBusy(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    const { assessment: saved, notes, regenerated } = r.value;
    if (assessment) toast.success(regenerated ? `Questions regenerated · ${saved.questionCount} items (${saved.generatedBy})` : "Assessment updated");
    else toast.success(`Draft created · ${saved.questionCount} items (${saved.generatedBy}). Review the questions, then activate it.`);
    notes.forEach((n) => toast.warning(n));
    onSaved?.(saved);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {assessment ? "Edit assessment" : "Create assessment"}
          </DialogTitle>
          <DialogDescription>Choose the job and categories. Questions are written by AI from the job description, or picked from your question bank. New assessments start as a Draft so you can review every question before activating.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field label="Assessment name *" error={errors.name}>
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Job *" error={errors.jobId}>
              <FilterSelect
                value={f.jobId}
                onChange={(v) => {
                  const j = db.jobs.find((x) => x.id === v);
                  setF({ ...f, jobId: v, name: assessment ? f.name : j ? `${j.title} Assessment` : f.name });
                  if (j && !assessment) setCounts(startCounts(j));
                }}
                options={jobs.map((j) => ({ value: j.id, label: `${j.title} (${j.status})` }))}
              />
            </Field>
            <Field label="Questions from">
              <FilterSelect
                value={mode}
                onChange={(v) => setMode(v as GenerationMode)}
                options={[
                  { value: "ai", label: "AI generation" },
                  { value: "bank", label: "Question bank" },
                ]}
              />
            </Field>
          </div>
          {job && (
            <p className="rounded-lg bg-muted/50 p-2.5 text-xs text-muted-foreground">
              {categoryLabel("Technical", dept)} questions will target: <b className="text-foreground">{job.skills.join(", ")}</b>
            </p>
          )}
          <div>
            <p className="mb-1.5 flex items-center text-sm font-medium">
              Categories & number of questions * <span className="ml-auto font-mono text-xs text-muted-foreground">{total} items</span>
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {allowed.map((c) => {
                const n = normalized[c] ?? 0;
                const max = c === "Coding" ? COUNT_LIMITS.coding : COUNT_LIMITS.mcqPerCategory;
                return (
                  <div key={c} className={cn("flex items-center gap-2 rounded-lg border p-2.5 text-sm", n > 0 && "border-primary/40 bg-accent/40")}>
                    <Checkbox checked={n > 0} onCheckedChange={(v) => setCounts({ ...counts, [c]: v ? (defaultCounts(dept)[c] ?? 5) : 0 })} aria-label={`Include ${categoryLabel(c, dept)}`} />
                    <span className="min-w-0 flex-1 truncate">{categoryLabel(c, dept)}</span>
                    <Input
                      type="number"
                      min={0}
                      max={max}
                      value={n}
                      onChange={(e) => setCounts({ ...counts, [c]: Math.max(0, Math.min(max, Math.floor(Number(e.target.value) || 0))) })}
                      className="h-7 w-14 text-center font-mono text-xs"
                      aria-label={`${categoryLabel(c, dept)} count`}
                    />
                  </div>
                );
              })}
            </div>
            {job && !categoriesFor(dept).includes("Coding") && <p className="mt-1 text-xs text-muted-foreground">Coding doesn&apos;t apply to {dept} roles.</p>}
            {errors.cats && <p className="mt-1 text-xs text-destructive">{errors.cats}</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Duration (min)" error={errors.duration}>
              <Input type="number" value={f.duration} onChange={(e) => setF({ ...f, duration: e.target.value })} />
            </Field>
            <Field label="Pass mark (%)" error={errors.passScore}>
              <Input type="number" value={f.passScore} onChange={(e) => setF({ ...f, passScore: e.target.value })} />
            </Field>
          </div>
          {Number(f.passScore) !== ASSESSMENT_PASS && <p className="text-xs text-warning-foreground">Note: the documented pass mark is {ASSESSMENT_PASS}%.</p>}
          {structural && <p className="text-xs text-muted-foreground">Changing the job or the question counts regenerates the question set (Draft assessments only).</p>}
          {mode === "ai" && (!assessment || structural) && <p className="text-xs text-muted-foreground">AI generation takes up to a minute. Every question is checked (four distinct options, one answer) before it is saved.</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} {busy ? "Generating…" : assessment ? "Save" : "Generate assessment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
