"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api-client";
import { ArrowDown, ArrowLeft, ArrowUp, Check, GripVertical, Plus, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FilterSelect, PageHeader, Panel, SimBadge } from "@/components/ui-kit";
import { SkillPicker } from "@/components/skill-picker";
import { stageTypes, workflowTemplates } from "@/lib/mock/seed";
import { jobActions } from "@/lib/mock/store";
import { allocate } from "@/lib/mock/question-bank";
import { ASSESSMENT_QUESTION_COUNT } from "@/lib/mock/logic";
import type { AssessmentCategory, Job, StageCfg } from "@/lib/mock/types";
import { cn } from "@/lib/utils";

const steps = ["Basic information", "Description & requirements", "Assessment & workflow", "Review & publish"];
const toOpts = (a: string[]) => a.map((v) => ({ value: v, label: v }));
const CATS: { id: AssessmentCategory; desc: string }[] = [
  { id: "Aptitude", desc: "Quantitative aptitude (percentages, ratios, speed, interest…)" },
  { id: "Reasoning", desc: "Logical & verbal reasoning (series, coding-decoding, syllogisms…)" },
  { id: "Technical", desc: "Questions generated from the job's required skills" },
  { id: "Coding", desc: "2 coding challenges matched to the job's skills (Engineering only)" },
];

type Errors = Partial<Record<string, string>>;

export function JobForm({ job }: { job?: Job }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<Errors>({});
  const [f, setF] = useState({
    title: job?.title ?? "",
    department: job?.department ?? "Engineering",
    type: job?.type ?? "Full-time",
    location: job?.location ?? "",
    vacancies: String(job?.vacancies ?? 1),
    minExp: String(job?.minExp ?? 2),
    maxExp: String(job?.maxExp ?? 5),
    salary: job?.salary ?? "",
    summary: job?.summary ?? "",
    responsibilities: (job?.responsibilities ?? []).join("\n"),
    education: job?.education ?? "B.E./B.Tech in CS or equivalent",
  });
  const [skills, setSkills] = useState<string[]>(job?.skills ?? []);
  const [optional, setOptional] = useState<string[]>(job?.optionalSkills ?? []);
  const [cats, setCats] = useState<AssessmentCategory[]>(job?.assessmentCategories ?? ["Aptitude", "Reasoning", "Technical", "Coding"]);
  const [stages, setStages] = useState<StageCfg[]>(job?.workflow ?? workflowTemplates["Software Developer"] ?? []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const codingAllowed = f.department === "Engineering";
  const effectiveCats = cats.filter((c) => c !== "Coding" || codingAllowed);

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
      if (!effectiveCats.some((c) => c !== "Coding")) e.cats = "Select at least one objective category (Aptitude, Reasoning or Technical)";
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
  const save = async (status: Job["status"]) => {
    for (const s of [0, 1, 2]) {
      if (!validate(s)) {
        setStep(s);
        toast.error("Please fix the highlighted fields");
        return;
      }
    }
    const input = {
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
      workflow: stages,
    };
    setSaving(true);
    try {
      if (job) {
        await jobActions.update(job.id, input);
        toast.success(`${input.title} updated`);
        router.push(`/hr/jobs/${job.id}`);
      } else {
        const created = await jobActions.create(input);
        toast.success(status === "Active" ? `${created.title} published` : "Saved as draft");
        router.push(`/hr/jobs/${created.id}`);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  const alloc = allocate(effectiveCats, ASSESSMENT_QUESTION_COUNT, effectiveCats.includes("Coding") ? 2 : 0);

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
              <FilterSelect value={f.department} onChange={(v) => setF({ ...f, department: v })} options={toOpts(["Engineering", "Design", "Product", "People", "Sales"])} />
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
                <SkillPicker value={skills} onChange={setSkills} exclude={optional} />
                {errors.skills && <p className="text-xs text-destructive">{errors.skills}</p>}
              </div>
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Nice-to-have skills</p>
                <SkillPicker value={optional} onChange={setOptional} exclude={skills} placeholder="Add an optional skill" />
              </div>
              <Field label="Education requirement *" error={errors.education}>
                <Input value={f.education} onChange={set("education")} />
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
          <Panel title="Assessment categories" action={<SimBadge label="AI generation simulated" />}>
            <p className="mb-3 text-sm text-muted-foreground">
              Pick categories — the {ASSESSMENT_QUESTION_COUNT}-question assessment is generated from the job description. HR does not write individual questions.
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {CATS.map((c) => {
                const disabled = c.id === "Coding" && !codingAllowed;
                const checked = cats.includes(c.id) && !disabled;
                return (
                  <label key={c.id} className={cn("flex items-start gap-3 rounded-lg border p-3", checked && "border-primary/40 bg-accent/40", disabled && "opacity-60")}>
                    <Checkbox checked={checked} disabled={disabled} onCheckedChange={(v) => setCats(v ? [...cats, c.id] : cats.filter((x) => x !== c.id))} className="mt-0.5" />
                    <span>
                      <span className="text-sm font-medium">
                        {c.id} {checked && <span className="font-mono text-xs text-muted-foreground">· {alloc[c.id] ?? 0} questions</span>}
                      </span>
                      <span className="block text-xs text-muted-foreground">{disabled ? "Coding challenges are available for Engineering roles only." : c.desc}</span>
                    </span>
                  </label>
                );
              })}
            </div>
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
                ["Education", f.education],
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
            <Panel title="Assessment plan" action={<SimBadge />}>
              <p className="flex items-center gap-2 text-sm">
                <Sparkles className="size-4 text-primary" /> {ASSESSMENT_QUESTION_COUNT} questions · 60 min · pass mark 70%
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                {effectiveCats.map((c) => (
                  <span key={c} className="rounded-md border px-2 py-1 text-xs">
                    {c} <span className="font-mono text-muted-foreground">{alloc[c]}</span>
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
          <Button disabled={saving} onClick={() => save(job.status)}>
            <Check className="size-4" /> Save changes
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button variant="outline" disabled={saving} onClick={() => save("Draft")}>
              Save draft
            </Button>
            <Button disabled={saving} onClick={() => save("Active")}>
              <Check className="size-4" /> Publish job
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
