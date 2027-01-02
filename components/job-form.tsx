"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api-client";
import { ArrowDown, ArrowLeft, ArrowUp, Check, GripVertical, Plus, Send, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog, Field, FilterSelect, PageHeader, Panel } from "@/components/ui-kit";
import { SkillPicker } from "@/components/skill-picker";
import { stageTypes, workflowTemplates } from "@/lib/mock/seed";
import { jobActions, jobApprovalActions } from "@/lib/mock/store";
import { SubmitForApprovalDialog } from "@/components/job-approval";
import { APPROVAL_FIELDS } from "@/lib/validation/job";

const FIELD_LABELS: Record<(typeof APPROVAL_FIELDS)[number], string> = {
  title: "the title",
  department: "the department",
  minExp: "the minimum experience",
  maxExp: "the maximum experience",
  summary: "the summary",
  responsibilities: "the responsibilities",
  education: "the education requirement",
  skills: "the required skills",
  optionalSkills: "the nice-to-have skills",
};
import { allocate } from "@/lib/mock/question-bank";
import { COUNT_LIMITS, DEFAULT_DEPARTMENT, DEPARTMENT_NAMES, categoriesFor, categoryLabel, countsError, defaultCounts, department, normalizeCounts, totalCount, type CategoryCounts } from "@/lib/departments";
import type { AssessmentCategory, Job, StageCfg } from "@/lib/mock/types";
import { cn } from "@/lib/utils";

const steps = ["Basic information", "Description & requirements", "Assessment & workflow", "Review & publish"];
const toOpts = (a: string[]) => a.map((v) => ({ value: v, label: v }));
const CAT_DESC: Record<AssessmentCategory, (domain: string) => string> = {
  Aptitude: () => "Quantitative aptitude (percentages, ratios, speed, interest…)",
  Reasoning: () => "Logical & verbal reasoning (series, coding-decoding, syllogisms…)",
  Technical: (d) => (d === "Technical" ? "Technical questions generated from the job's required skills" : `${d} questions generated from the job's required skills`),
  Coding: () => "Coding challenges matched to the job's skills (number of challenges)",
};

/** Initial counts for an existing job: saved counts, else its categories split across 40. */
function initialCounts(job: Job | undefined, dept: string): CategoryCounts {
  if (job?.assessmentCounts && Object.keys(job.assessmentCounts).length) return normalizeCounts(job.assessmentCounts, dept);
  if (job) return normalizeCounts(allocate(job.assessmentCategories, 40, job.assessmentCategories.includes("Coding") ? 2 : 0), dept);
  return defaultCounts(dept);
}

type Errors = Partial<Record<string, string>>;

export function JobForm({ job }: { job?: Job }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [f, setF] = useState({
    title: job?.title ?? "",
    department: job ? department(job.department).name : DEFAULT_DEPARTMENT,
    type: job?.type ?? "Full-time",
    location: job?.location ?? "",
    vacancies: String(job?.vacancies ?? 1),
    minExp: String(job?.minExp ?? 2),
    maxExp: String(job?.maxExp ?? 5),
    salary: job?.salary ?? "",
    summary: job?.summary ?? "",
    responsibilities: (job?.responsibilities ?? []).join("\n"),
    education: job?.education ?? "",
  });
  const [skills, setSkills] = useState<string[]>(job?.skills ?? []);
  const [optional, setOptional] = useState<string[]>(job?.optionalSkills ?? []);
  const [counts, setCounts] = useState<CategoryCounts>(() => initialCounts(job, job ? department(job.department).name : DEFAULT_DEPARTMENT));
  const [stages, setStages] = useState<StageCfg[]>(job?.workflow ?? workflowTemplates["Software Developer"] ?? []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const dept = department(f.department);
  const allowedCats = categoriesFor(f.department);
  const effective = normalizeCounts(counts, f.department);
  const effectiveCats = allowedCats.filter((c) => (effective[c] ?? 0) > 0);
  const label = (c: AssessmentCategory) => categoryLabel(c, f.department);
  const changeDepartment = (v: string) => {
    setF({ ...f, department: v, education: f.education });
    setCounts(defaultCounts(v)); // a department brings its own categories (e.g. no Coding for HR)
  };

  const validate = (s: number) => {
    const e: Errors = {};
    if (s === 0) {
      if (f.title.trim().length < 3) e.title = "Enter a job title (min 3 characters)";
      if (!f.location.trim()) e.location = "Location is required";
      if (!(Number(f.vacancies) >= 1)) e.vacancies = "At least 1 vacancy";
      if (Number(f.minExp) < 0) e.minExp = "Cannot be negative";
      if (Number(f.maxExp) < Number(f.minExp)) e.maxExp = "Max must be ≥ min experience";
    }
    if (s === 1) {
      if (f.summary.trim().length < 20) e.summary = "Write a summary of at least 20 characters";
      if (skills.length < 2) e.skills = "Select at least two required skills (used for screening and question generation)";
      if (!f.education.trim()) e.education = "Education requirement is required";
    }
    if (s === 2) {
      const msg = countsError(counts, f.department);
      if (msg) e.cats = msg;
      if (stages.length === 0) e.stages = "Add at least one workflow stage";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };
  const next = () => validate(step) && setStep((s) => s + 1);
  const move = (i: number, d: number) => {
    const a = [...stages];
    const [x] = a.splice(i, 1);
    if (x) a.splice(i + d, 0, x);
    setStages(a);
  };
  const upd = (i: number, p: Partial<StageCfg>) => setStages(stages.map((s, j) => (j === i ? { ...s, ...p } : s)));

  const [saving, setSaving] = useState(false);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [resetConfirm, setResetConfirm] = useState<(typeof APPROVAL_FIELDS)[number][] | null>(null);
  /** the draft created by "Submit for approval", so a failed submit doesn't create a second job */
  const createdRef = useRef<Job | null>(null);
  const validAll = () => {
    for (const s of [0, 1, 2]) {
      if (!validate(s)) {
        setStep(s);
        toast.error("Please fix the highlighted fields");
        return false;
      }
    }
    return true;
  };
  const buildInput = (status: Job["status"]) => ({
      title: f.title.trim(),
      department: f.department,
      location: f.location.trim(),
      minExp: Number(f.minExp),
      maxExp: Number(f.maxExp),
      vacancies: Number(f.vacancies),
      status,
      type: f.type,
      salary: f.salary.trim() || "Not disclosed",
      summary: f.summary.trim(),
      responsibilities: f.responsibilities.split("\n").map((x) => x.trim()).filter(Boolean),
      education: f.education.trim(),
      skills,
      optionalSkills: optional,
      assessmentCategories: effectiveCats,
      assessmentCounts: effective,
      workflow: stages,
  });
  /** Fields that need a new approval when changed on an approved job (same list as the server). */
  const approvalChanges = (input: ReturnType<typeof buildInput>) =>
    job && job.approvalStatus === "Approved" ? APPROVAL_FIELDS.filter((k) => JSON.stringify(input[k]) !== JSON.stringify(job[k])) : [];

  const save = async (confirmedReset = false) => {
    if (!validAll()) return;
    const input = buildInput(job ? job.status : "Draft");
    if (job && !confirmedReset) {
      const changed = approvalChanges(input);
      if (changed.length) return setResetConfirm(changed);
    }
    setSaving(true);
    try {
      if (job) {
        const saved = await jobActions.update(job.id, input);
        toast.success(saved.approvalStatus !== job.approvalStatus ? `${input.title} updated. Submit it for approval again to publish it.` : `${input.title} updated`);
        router.push(`/hr/jobs/${job.id}`);
      } else {
        const created = createdRef.current ?? (await jobActions.create(input));
        toast.success(`${created.title} saved as draft`);
        router.push(`/hr/jobs/${created.id}`);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  /** Create the draft (once) and send it to the chosen approver. */
  const createAndSubmit = async (approverUserId: string, note: string) => {
    try {
      const created = createdRef.current ?? (await jobActions.create(buildInput("Draft")));
      createdRef.current = created;
      const r = await jobApprovalActions.act(created.id, { action: "submit", approverUserId, note });
      if (!r.ok) {
        toast.error(`${created.title} was saved as a draft, but couldn't be submitted: ${r.error}`);
        router.push(`/hr/jobs/${created.id}`);
        return false;
      }
      const emailed = r.value.emails.every((e) => e.sent);
      (emailed ? toast.success : toast.warning)(`${created.title} was sent to ${r.value.job.approverName} for approval${emailed ? "" : ", but the email couldn't be sent"}. It goes live once approved.`);
      router.push(`/hr/jobs/${created.id}`);
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    }
  };
  const total = totalCount(effective);

  return (
    <>
      <Link href={job ? `/hr/jobs/${job.id}` : "/hr/jobs"} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {job ? job.title : "Jobs"}
      </Link>
      <PageHeader title={job ? "Edit job" : "Create job"} description="Define the role, its requirements, assessment categories and hiring workflow." />
      <ol className="mb-6 grid grid-cols-4 gap-2">
        {steps.map((s, i) => (
          <li key={s} className="space-y-2">
            <button type="button" className="w-full text-left" onClick={() => (i < step || validate(step)) && setStep(i)}>
              <div className={cn("h-1 rounded-full", i <= step ? "bg-ai" : "bg-muted")} />
              <p className={cn("mt-2 hidden text-xs sm:block", i === step ? "font-semibold" : "text-muted-foreground")}>
                <span className="font-mono">0{i + 1}</span> {s}
              </p>
            </button>
          </li>
        ))}
      </ol>
      <p className="mb-3 text-sm font-semibold sm:hidden">{steps[step]}</p>

      {step === 0 && (
        <Panel>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Job title *" error={errors.title} className="sm:col-span-2">
              <Input value={f.title} onChange={set("title")} placeholder="e.g. Senior React Developer" />
            </Field>
            <Field label="Department">
              <FilterSelect value={f.department} onChange={changeDepartment} options={toOpts(DEPARTMENT_NAMES)} />
            </Field>
            <Field label="Employment type">
              <FilterSelect value={f.type} onChange={(v) => setF({ ...f, type: v })} options={toOpts(["Full-time", "Part-time", "Contract", "Internship"])} />
            </Field>
            <Field label="Location *" error={errors.location}>
              <Input value={f.location} onChange={set("location")} placeholder="Bengaluru · Hybrid" />
            </Field>
            <Field label="Vacancies *" error={errors.vacancies}>
              <Input type="number" min={1} value={f.vacancies} onChange={set("vacancies")} />
            </Field>
            <Field label="Min experience (yrs) *" error={errors.minExp}>
              <Input type="number" min={0} value={f.minExp} onChange={set("minExp")} />
            </Field>
            <Field label="Max experience (yrs) *" error={errors.maxExp}>
              <Input type="number" min={0} value={f.maxExp} onChange={set("maxExp")} />
            </Field>
            <Field label="Salary range" className="sm:col-span-2">
              <Input value={f.salary} onChange={set("salary")} placeholder="₹12–20 LPA" />
            </Field>
          </div>
        </Panel>
      )}

      {step === 1 && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="Description">
            <div className="grid gap-4">
              <Field label="Job summary *" error={errors.summary}>
                <Textarea rows={3} value={f.summary} onChange={set("summary")} />
              </Field>
              <Field label="Responsibilities (one per line)">
                <Textarea rows={5} value={f.responsibilities} onChange={set("responsibilities")} />
              </Field>
            </div>
          </Panel>
          <Panel title="Requirements (used by AI screening)">
            <div className="grid gap-4">
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Required skills *</p>
                <SkillPicker value={skills} onChange={setSkills} exclude={optional} suggestions={dept.skills} placeholder="Add a skill or pick a suggestion" />
                {errors.skills && <p className="text-xs text-destructive">{errors.skills}</p>}
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Nice-to-have skills</p>
                <SkillPicker value={optional} onChange={setOptional} exclude={skills} suggestions={dept.optionalSkills} placeholder="Add an optional skill" />
              </div>
              <Field label="Education requirement *" error={errors.education}>
                <Input value={f.education} onChange={set("education")} placeholder={dept.educationPlaceholder} />
              </Field>
              <p className="rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground">
                Screening weights: required skills 60% · experience fit ({f.minExp}–{f.maxExp} yrs) 25% · education 15% · up to +5 for nice-to-have skills. Candidates scoring ≥ 70% become eligible for assessment.
              </p>
            </div>
          </Panel>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-6">
          <Panel title="Assessment categories" action={<span className="font-mono text-xs text-muted-foreground">{total} items</span>}>
            <p className="mb-3 text-sm text-muted-foreground">
              Choose the categories for <b className="text-foreground">{f.department}</b> and how many questions each gets. The AI writes the questions from the job description; HR does not write them.
              {!dept.coding && " Coding doesn't apply to this department."}
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {allowedCats.map((c) => {
                const n = effective[c] ?? 0;
                const checked = n > 0;
                const max = c === "Coding" ? COUNT_LIMITS.coding : COUNT_LIMITS.mcqPerCategory;
                return (
                  <div key={c} className={cn("flex items-start gap-3 rounded-lg border p-3", checked && "border-primary/40 bg-accent/40")}>
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(v) => setCounts({ ...counts, [c]: v ? (defaultCounts(f.department)[c] ?? 5) : 0 })}
                      className="mt-0.5"
                      aria-label={`Include ${label(c)}`}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{label(c)}</span>
                      <span className="block text-xs text-muted-foreground">{CAT_DESC[c](dept.domainLabel)}</span>
                    </span>
                    <Input
                      type="number"
                      min={0}
                      max={max}
                      value={n}
                      onChange={(e) => setCounts({ ...counts, [c]: Math.max(0, Math.min(max, Math.floor(Number(e.target.value) || 0))) })}
                      className="h-8 w-16 shrink-0 text-center font-mono"
                      aria-label={`${label(c)} — number of ${c === "Coding" ? "challenges" : "questions"}`}
                    />
                  </div>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Up to {COUNT_LIMITS.mcqPerCategory} questions per category and {COUNT_LIMITS.totalMcq} multiple-choice questions in total{dept.coding ? `; Coding is the number of coding challenges (max ${COUNT_LIMITS.coding})` : ""}.
            </p>
            {errors.cats && <p className="mt-2 text-sm text-destructive">{errors.cats}</p>}
          </Panel>

          <Panel title="Recruitment workflow">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Start from a template:</span>
              {Object.keys(workflowTemplates).map((t) => (
                <Button
                  key={t}
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setStages([...(workflowTemplates[t] ?? [])]);
                    toast(`${t} template applied`);
                  }}
                >
                  {t}
                </Button>
              ))}
            </div>
            {errors.stages && <p className="mb-2 text-sm text-destructive">{errors.stages}</p>}
            <ol className="space-y-3">
              {stages.map((s, i) => (
                <li key={i} className="rounded-xl border bg-card p-3">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
                    <div className="flex items-center gap-3">
                      <GripVertical className="hidden size-4 text-muted-foreground lg:block" />
                      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ai font-mono text-xs font-semibold text-primary-foreground">{i + 1}</span>
                    </div>
                    <Input value={s.name} onChange={(e) => upd(i, { name: e.target.value })} className="lg:max-w-56" aria-label="Stage name" />
                    <FilterSelect value={s.type} onChange={(v) => upd(i, { type: v })} options={toOpts(stageTypes)} className="lg:w-48" />
                    <div className="flex flex-1 items-center gap-3">
                      <label className="flex items-center gap-2 text-xs">
                        <Input type="number" value={s.pass} onChange={(e) => upd(i, { pass: Number(e.target.value) })} className="w-16" aria-label="Pass mark" /> pass
                      </label>
                      <label className="flex items-center gap-2 text-xs">
                        <Switch checked={s.mandatory} onCheckedChange={(v) => upd(i, { mandatory: v })} /> Required
                      </label>
                      <div className="ml-auto flex">
                        <Button size="icon" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                          <ArrowUp className="size-4" />
                        </Button>
                        <Button size="icon" variant="ghost" disabled={i === stages.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                          <ArrowDown className="size-4" />
                        </Button>
                        <Button size="icon" variant="ghost" onClick={() => setStages(stages.filter((_, j) => j !== i))} aria-label="Delete stage">
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            <Button variant="outline" className="mt-3 w-full border-dashed" onClick={() => setStages([...stages, { name: "New stage", type: "Custom Stage", mandatory: false, pass: 0 }])}>
              <Plus className="size-4" /> Add stage
            </Button>
          </Panel>
        </div>
      )}

      {step === 3 && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Panel title="Job summary">
            <dl className="grid grid-cols-2 gap-4 text-sm">
              {[
                ["Title", f.title],
                ["Department", f.department],
                ["Type", f.type],
                ["Location", f.location],
                ["Vacancies", f.vacancies],
                ["Experience", `${f.minExp}–${f.maxExp} yrs`],
                ["Salary", f.salary || "—"],
                ["Education", f.education || "—"],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd className="mt-0.5 font-medium">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 border-t pt-4 text-sm">
              <p className="text-xs text-muted-foreground">Required skills</p>
              <div className="mt-1 flex flex-wrap gap-1">{skills.map((s) => <span key={s} className="rounded bg-accent px-1.5 py-0.5 text-xs text-accent-foreground">{s}</span>)}</div>
              {optional.length > 0 && (
                <>
                  <p className="mt-3 text-xs text-muted-foreground">Nice to have</p>
                  <div className="mt-1 flex flex-wrap gap-1">{optional.map((s) => <span key={s} className="rounded border px-1.5 py-0.5 text-xs">{s}</span>)}</div>
                </>
              )}
              <p className="mt-3 text-muted-foreground">{f.summary}</p>
            </div>
          </Panel>
          <div className="space-y-6">
            <Panel title="Assessment plan">
              <p className="flex items-center gap-2 text-sm">
                <Sparkles className="size-4 text-primary" /> {total} items · 60 min · pass mark 70%
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {effectiveCats.map((c) => (
                  <span key={c} className="rounded-md border px-2 py-1 text-xs">
                    {label(c)} <span className="font-mono text-muted-foreground">{effective[c]}</span>
                  </span>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Create the assessment from the job page or Assessments after saving.</p>
            </Panel>
            <Panel title={`Workflow · ${stages.length} stages`}>
              <ol className="space-y-2 text-sm">
                {stages.map((s, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <span className="grid size-6 place-items-center rounded-full bg-ai font-mono text-[10px] text-primary-foreground">{i + 1}</span>
                    {s.name} <span className="text-xs text-muted-foreground">· {s.type}</span>
                  </li>
                ))}
              </ol>
            </Panel>
          </div>
        </div>
      )}

      <div className="sticky bottom-0 mt-6 flex justify-between gap-2 border-t bg-background/90 py-4 backdrop-blur">
        <div className="flex gap-2">
          <Button variant="outline" disabled={step === 0} onClick={() => setStep(step - 1)}>
            Back
          </Button>
          <Button variant="ghost" onClick={() => router.push(job ? `/hr/jobs/${job.id}` : "/hr/jobs")}>
            Cancel
          </Button>
        </div>
        {step < 3 ? (
          <Button onClick={next}>Continue</Button>
        ) : job ? (
          <Button disabled={saving || job.approvalStatus === "Pending"} title={job.approvalStatus === "Pending" ? "Withdraw the approval request on the job page before editing" : undefined} onClick={() => save()}>
            <Check className="size-4" /> Save changes
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" disabled={saving} onClick={() => save()}>
              Save draft
            </Button>
            <Button disabled={saving} onClick={() => validAll() && setSubmitOpen(true)}>
              <Send className="size-4" /> Submit for approval
            </Button>
          </div>
        )}
      </div>
      {job?.approvalStatus === "Pending" && (
        <p className="pb-2 text-right text-xs text-muted-foreground">This job is waiting for {job.approverName ?? "approval"}. Withdraw the request on the job page to edit it.</p>
      )}

      {!job && (
        <SubmitForApprovalDialog open={submitOpen} onOpenChange={setSubmitOpen} department={f.department} onSubmit={createAndSubmit} onSaveDraft={() => void save()} />
      )}
      <ConfirmDialog
        open={!!resetConfirm}
        onOpenChange={(o) => !o && setResetConfirm(null)}
        title="This change needs a new approval"
        description={
          <>
            You changed {resetConfirm?.map((k) => FIELD_LABELS[k]).join(", ")}. {job?.status === "Active" ? "The job will go offline (back to draft) " : "The job "}
            until it is approved again.
          </>
        }
        confirmLabel="Save and reset approval"
        onConfirm={() => (setResetConfirm(null), void save(true))}
      />
    </>
  );
}
