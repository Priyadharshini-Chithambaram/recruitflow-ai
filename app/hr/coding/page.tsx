"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  AlertCircle,
  Check,
  Code2,
  Copy,
  Pencil,
  Plus,
  Search,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EmptyState, Field, FilterSelect, opts, PageHeader, StatusBadge } from "@/components/ui-kit";
import { challengeActions, useDb } from "@/lib/mock/store";
import type { Challenge, Difficulty } from "@/lib/mock/types";

const defaultStarter = `function solution(input) {
  // Write your implementation here
  return input;
}`;

interface ChallengeFormData {
  title: string;
  difficulty: Difficulty;
  languages: string;
  timeLimit: number;
  tags: string;
  skills: string;
  description: string;
  starter: string;
  signals: string;
  tests: { input: string; expected: string }[];
}

const emptyForm: ChallengeFormData = {
  title: "",
  difficulty: "Medium",
  languages: "JavaScript, TypeScript, Python",
  timeLimit: 30,
  tags: "Algorithms, Problem Solving",
  skills: "JavaScript, TypeScript",
  description: "",
  starter: defaultStarter,
  signals: "return, for, while, map",
  tests: [{ input: "testInput", expected: "expectedOutput" }],
};

export default function CodingPage() {
  const db = useDb();
  const [diff, setDiff] = useState("all");
  const [search, setSearch] = useState("");
  const [sel, setSel] = useState<Challenge | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<ChallengeFormData>(emptyForm);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});

  // Delete dialog state
  const [deletingChallenge, setDeletingChallenge] = useState<Challenge | null>(null);

  // Copied code feedback
  const [copied, setCopied] = useState(false);

  // Only challenges AI-generated for a job (legacy library ones are kept server-side for old results only).
  const [job, setJob] = useState("all");
  const generated = db.challenges.filter((c) => c.source === "generated");
  const jobOptions = [...new Set(generated.map((c) => c.jobId).filter((j): j is string => !!j))].map((id) => ({ value: id, label: db.jobs.find((x) => x.id === id)?.title ?? id }));
  const jobTitle = (id?: string) => (id ? db.jobs.find((x) => x.id === id)?.title ?? "Deleted job" : "—");
  const rows = generated.filter((c) => {
    if (job !== "all" && c.jobId !== job) return false;
    const matchDiff = diff === "all" || c.difficulty === diff;
    const matchSearch =
      search.trim() === "" ||
      c.title.toLowerCase().includes(search.toLowerCase()) ||
      c.description.toLowerCase().includes(search.toLowerCase()) ||
      c.tags.some((t) => t.toLowerCase().includes(search.toLowerCase())) ||
      c.skills.some((s) => s.toLowerCase().includes(search.toLowerCase()));
    return matchDiff && matchSearch;
  });

  const openEditModal = (c: Challenge) => {
    setEditingId(c.id);
    setFormData({
      title: c.title,
      difficulty: c.difficulty,
      languages: c.languages.join(", "),
      timeLimit: c.timeLimit,
      tags: c.tags.join(", "),
      skills: c.skills.join(", "),
      description: c.description,
      starter: c.starter,
      signals: c.signals.join(", "),
      tests: c.tests.length > 0 ? c.tests : [{ input: "", expected: "" }],
    });
    setFormErrors({});
    setModalOpen(true);
  };

  const handleTestChange = (index: number, key: "input" | "expected", value: string) => {
    const nextTests = [...formData.tests];
    nextTests[index] = { ...nextTests[index], [key]: value };
    setFormData({ ...formData, tests: nextTests });
  };

  const addTest = () => {
    setFormData({
      ...formData,
      tests: [...formData.tests, { input: "", expected: "" }],
    });
  };

  const removeTest = (index: number) => {
    if (formData.tests.length <= 1) {
      toast.error("At least one test case is required");
      return;
    }
    setFormData({
      ...formData,
      tests: formData.tests.filter((_, i) => i !== index),
    });
  };

  const validateForm = () => {
    const errors: Record<string, string> = {};
    if (!formData.title.trim()) errors.title = "Challenge title is required";
    if (!formData.description.trim()) errors.description = "Problem description is required";
    if (!formData.starter.trim()) errors.starter = "Starter code template is required";
    if (formData.timeLimit <= 0) errors.timeLimit = "Time limit must be greater than 0";
    if (!formData.languages.trim()) errors.languages = "Specify at least one programming language";
    if (!formData.skills.trim()) errors.skills = "Specify evaluated skills";

    const hasEmptyTest = formData.tests.some((t) => !t.input.trim() || !t.expected.trim());
    if (hasEmptyTest) errors.tests = "All test cases must have both input and expected output";

    setFormErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSave = async () => {
    if (!validateForm()) {
      toast.error("Please fill in all required fields");
      return;
    }

    const payload = {
      title: formData.title.trim(),
      difficulty: formData.difficulty,
      timeLimit: Number(formData.timeLimit),
      languages: formData.languages
        .split(",")
        .map((l) => l.trim())
        .filter(Boolean),
      tags: formData.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
      skills: formData.skills
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      signals: formData.signals
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      description: formData.description.trim(),
      starter: formData.starter.trim(),
      tests: formData.tests.map((t) => ({
        input: t.input.trim(),
        expected: t.expected.trim(),
      })),
    };

    if (editingId) {
      const updated = await challengeActions.update(editingId, payload);
      if (updated.ok) {
        toast.success(`Challenge "${payload.title}" updated`);
        if (sel?.id === editingId) {
          setSel(updated.value);
        }
      } else {
        toast.error(updated.error);
        return;
      }
    } else {
      const created = await challengeActions.create(payload);
      if (!created.ok) {
        toast.error(created.error);
        return;
      }
      toast.success(`Challenge "${created.value.title}" created`);
    }

    setModalOpen(false);
  };

  const handleDelete = async () => {
    if (!deletingChallenge) return;
    const res = await challengeActions.remove(deletingChallenge.id);
    if (res.ok) {
      toast.success(`Challenge "${deletingChallenge.title}" deleted`);
      if (sel?.id === deletingChallenge.id) {
        setSel(null);
      }
    } else {
      toast.error(res.error);
    }
    setDeletingChallenge(null);
  };

  const copyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    toast.success("Starter code copied to clipboard");
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <>
      <PageHeader
        title="Coding challenges"
        description="Coding challenges are generated by AI for each job when its assessments are generated (up to 10 assessments per job, then reused). Reference solutions are shown in the assessment's question preview."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <FilterSelect value={job} onChange={setJob} options={[{ value: "all", label: "All jobs" }, ...jobOptions]} className="w-52" />
            <FilterSelect
              value={diff}
              onChange={setDiff}
              options={opts("All levels", ["Easy", "Medium", "Hard"])}
              className="w-36"
            />
          </div>
        }
      />

      {/* Search and Filters Bar */}
      <div className="mb-5 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search challenges by title, skills, tags, or description..."
            className="bg-card pl-9 text-sm"
          />
        </div>
      </div>

      {/* Challenges Grid */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {rows.map((c) => {
          const usedCount = db.assessments.filter((a) => a.challengeIds.includes(c.id)).length;
          return (
            <div
              key={c.id}
              className="group relative flex flex-col justify-between rounded-xl border bg-card p-5 shadow-card transition hover:border-primary/40 hover:shadow-glow"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="grid size-9 place-items-center rounded-lg bg-accent text-accent-foreground">
                    <Code2 className="size-4" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge value={c.difficulty} />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(c);
                      }}
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                      title="Edit challenge"
                    >
                      <Pencil className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeletingChallenge(c);
                      }}
                      className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      title="Delete challenge"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSel(c)}
                  className="mt-3 block w-full text-left"
                >
                  <p className="font-semibold text-foreground group-hover:text-primary transition-colors">
                    {c.title}
                  </p>
                  <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{c.description}</p>
                </button>

                <div className="mt-3 flex flex-wrap gap-1">
                  <span className="rounded bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-foreground">{jobTitle(c.jobId)}</span>
                  {c.skills.map((t) => (
                    <span key={t} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                      {t}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1">
                  <Timer className="size-3.5" />
                  {c.timeLimit} min
                </span>
                <button
                  type="button"
                  onClick={() => setSel(c)}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  used in {usedCount} assessment(s)
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {rows.length === 0 && (
        <EmptyState text={search ? "No challenges match your search filter." : "No coding challenges yet. They are generated automatically with each job's assessments."} />
      )}

      {/* Detail View Sheet */}
      <Sheet open={!!sel} onOpenChange={(o) => !o && setSel(null)}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
          {sel && (
            <>
              <SheetHeader className="pr-6">
                <div className="flex items-center justify-between gap-2">
                  <SheetTitle className="text-xl">{sel.title}</SheetTitle>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 gap-1 text-xs"
                      onClick={() => openEditModal(sel)}
                    >
                      <Pencil className="size-3.5" /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-8 gap-1 text-xs"
                      onClick={() => setDeletingChallenge(sel)}
                    >
                      <Trash2 className="size-3.5" /> Delete
                    </Button>
                  </div>
                </div>
              </SheetHeader>
              <div className="space-y-5 px-4 pb-6 pt-4">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={sel.difficulty} />
                  <span className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs text-muted-foreground">
                    <Timer className="size-3" /> {sel.timeLimit} minutes
                  </span>
                  {sel.languages.map((l) => (
                    <span key={l} className="rounded-md border bg-muted/40 px-2 py-0.5 text-xs font-mono">
                      {l}
                    </span>
                  ))}
                </div>

                <div>
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Problem Description</h4>
                  <p className="mt-1 text-sm leading-relaxed text-foreground whitespace-pre-wrap">{sel.description}</p>
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Starter Code</span>
                    <button
                      type="button"
                      onClick={() => copyCode(sel.starter)}
                      className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
                    >
                      {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
                      {copied ? "Copied" : "Copy code"}
                    </button>
                  </div>
                  <pre className="overflow-x-auto rounded-lg bg-navy p-4 font-mono text-xs text-navy-foreground">
                    {sel.starter}
                  </pre>
                </div>

                <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs leading-relaxed text-foreground">
                  <strong>Simulated evaluation:</strong> A candidate submission passes when it adds valid logic and includes expected code patterns (
                  <span className="font-mono text-primary font-semibold">{sel.signals.join(", ")}</span>).
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Sample Test Cases</h4>
                  <ul className="space-y-2">
                    {sel.tests.map((t, i) => (
                      <li key={i} className="rounded-lg border bg-muted/20 p-3 font-mono text-xs">
                        <div className="flex items-start gap-2">
                          <span className="text-muted-foreground font-semibold">Input:</span>
                          <span className="text-foreground">{t.input}</span>
                        </div>
                        <div className="mt-1 flex items-start gap-2">
                          <span className="text-success font-semibold">Expected:</span>
                          <span className="text-foreground">{t.expected}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>

                <div>
                  <h4 className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Tags & Skills</h4>
                  <div className="flex flex-wrap gap-1.5">
                    {sel.skills.map((s) => (
                      <span key={s} className="rounded-md bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">
                        {s}
                      </span>
                    ))}
                    {sel.tags.map((t) => (
                      <span key={t} className="rounded-md border px-2 py-0.5 text-xs text-muted-foreground">
                        {t}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Create / Edit Dialog */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit coding challenge" : "Create new coding challenge"}</DialogTitle>
            <DialogDescription>
              Define the problem statement, supported languages, starter code template, and evaluation test cases.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Field label="Challenge title *" error={formErrors.title}>
                  <Input
                    value={formData.title}
                    onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                    placeholder="e.g. Reverse a Linked List"
                  />
                </Field>
              </div>
              <div>
                <Field label="Difficulty">
                  <FilterSelect
                    value={formData.difficulty}
                    onChange={(v) => setFormData({ ...formData, difficulty: v as Difficulty })}
                    options={[
                      { value: "Easy", label: "Easy" },
                      { value: "Medium", label: "Medium" },
                      { value: "Hard", label: "Hard" },
                    ]}
                  />
                </Field>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Time limit (minutes) *" error={formErrors.timeLimit}>
                <Input
                  type="number"
                  min={5}
                  max={120}
                  value={formData.timeLimit}
                  onChange={(e) => setFormData({ ...formData, timeLimit: Number(e.target.value) })}
                />
              </Field>
              <Field label="Languages (comma-separated) *" error={formErrors.languages}>
                <Input
                  value={formData.languages}
                  onChange={(e) => setFormData({ ...formData, languages: e.target.value })}
                  placeholder="JavaScript, TypeScript, Python"
                />
              </Field>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Evaluated skills (comma-separated) *" error={formErrors.skills}>
                <Input
                  value={formData.skills}
                  onChange={(e) => setFormData({ ...formData, skills: e.target.value })}
                  placeholder="JavaScript, Data Structures, React"
                />
              </Field>
              <Field label="Tags / Topics (comma-separated)">
                <Input
                  value={formData.tags}
                  onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
                  placeholder="Arrays, Two Pointers, Strings"
                />
              </Field>
            </div>

            <Field label="Problem description *" error={formErrors.description}>
              <Textarea
                rows={4}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Explain the problem statement, constraints, and requirements..."
              />
            </Field>

            <Field label="Starter code template *" error={formErrors.starter}>
              <Textarea
                rows={5}
                className="font-mono text-xs"
                value={formData.starter}
                onChange={(e) => setFormData({ ...formData, starter: e.target.value })}
                placeholder="function solution(args) {\n  // Code here\n}"
              />
            </Field>

            <Field label="Evaluation signals (comma-separated keywords)">
              <Input
                value={formData.signals}
                onChange={(e) => setFormData({ ...formData, signals: e.target.value })}
                placeholder="keywords to look for: return, for, map, filter, while"
              />
            </Field>

            {/* Test Cases Builder */}
            <div className="space-y-2 border-t pt-3">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-foreground">Sample Test Cases *</h4>
                  <p className="text-xs text-muted-foreground">Provide test input and expected outputs for candidate validation.</p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={addTest} className="gap-1 text-xs">
                  <Plus className="size-3.5" /> Add test
                </Button>
              </div>

              {formErrors.tests && <p className="text-xs text-destructive">{formErrors.tests}</p>}

              <div className="space-y-2.5">
                {formData.tests.map((test, idx) => (
                  <div key={idx} className="flex items-center gap-2 rounded-lg border bg-muted/20 p-2.5">
                    <span className="font-mono text-xs text-muted-foreground">#{idx + 1}</span>
                    <Input
                      value={test.input}
                      onChange={(e) => handleTestChange(idx, "input", e.target.value)}
                      placeholder="Input (e.g. [2, 7, 11], target: 9)"
                      className="font-mono text-xs"
                    />
                    <Input
                      value={test.expected}
                      onChange={(e) => handleTestChange(idx, "expected", e.target.value)}
                      placeholder="Expected Output (e.g. [0, 1])"
                      className="font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      onClick={() => removeTest(idx)}
                      disabled={formData.tests.length <= 1}
                      className="text-muted-foreground hover:text-destructive shrink-0"
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <DialogFooter className="border-t pt-3">
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleSave}>
              {editingId ? "Save changes" : "Create challenge"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Alert Dialog */}
      <AlertDialog open={!!deletingChallenge} onOpenChange={(o) => !o && setDeletingChallenge(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="size-5" /> Delete coding challenge?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <strong>{deletingChallenge?.title}</strong>?
              {deletingChallenge &&
                db.assessments.filter((a) => a.challengeIds.includes(deletingChallenge.id)).length > 0 && (
                  <span className="mt-2 block rounded-md bg-warning/15 p-2 text-xs text-warning-foreground font-medium border border-warning/30">
                    Warning: This challenge is currently referenced by{" "}
                    {db.assessments.filter((a) => a.challengeIds.includes(deletingChallenge.id)).length} assessment(s).
                    Deleting it will remove it from those assessments.
                  </span>
                )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete challenge
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}