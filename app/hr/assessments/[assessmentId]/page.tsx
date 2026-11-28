"use client";

import { use, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CheckCircle2, Code2, Loader2, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Field, FilterSelect, Panel, SimBadge, StatusBadge } from "@/components/ui-kit";
import { AssessmentFormDialog } from "@/components/assessment-form";
import { assessmentActions, sel, useDb } from "@/lib/mock/store";
import type { Question } from "@/lib/mock/types";
import { mcqSchema } from "@/lib/validation/assessment";
import { cn } from "@/lib/utils";

/** HR correction of a generated question: text, the four options, the correct answer and difficulty. */
function QuestionEditor({ assessmentId, q, onClose }: { assessmentId: string; q: Question; onClose: () => void }) {
  const [d, setD] = useState({ text: q.text, options: [...(q.options ?? ["", "", "", ""])], answer: q.answer ?? 0, difficulty: q.difficulty });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async () => {
    const v = mcqSchema.safeParse({ ...d, skill: q.skill });
    if (!v.success) return setErr(v.error.issues[0]?.message ?? "Check the question");
    setBusy(true);
    const r = await assessmentActions.editQuestion(assessmentId, q.id, v.data);
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    toast.success("Question updated");
    onClose();
  };
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit question</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <Field label="Question">
            <Textarea value={d.text} onChange={(e) => setD({ ...d, text: e.target.value })} rows={3} />
          </Field>
          {d.options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input type="radio" name="correct" checked={d.answer === i} onChange={() => setD({ ...d, answer: i })} aria-label={`Option ${String.fromCharCode(65 + i)} is correct`} />
              <Input value={o} onChange={(e) => setD({ ...d, options: d.options.map((x, j) => (j === i ? e.target.value : x)) })} aria-label={`Option ${String.fromCharCode(65 + i)}`} />
            </div>
          ))}
          <Field label="Difficulty">
            <FilterSelect value={d.difficulty} onChange={(v) => setD({ ...d, difficulty: v as Question["difficulty"] })} options={["Easy", "Medium", "Hard"].map((v) => ({ value: v, label: v }))} />
          </Field>
          {err && <p className="text-xs text-destructive">{err}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />} Save question
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function AssessmentDetailPage({ params }: { params: Promise<{ assessmentId: string }> }) {
  const { assessmentId } = use(params);
  const db = useDb();
  const [cat, setCat] = useState("all");
  const [showAnswers, setShowAnswers] = useState(false);
  const [edit, setEdit] = useState(false);
  const [editing, setEditing] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  const a = db.assessments.find((x) => x.id === assessmentId);
  if (!a)
    return (
      <EmptyState
        text="Assessment not found."
        action={
          <Button asChild variant="outline">
            <Link href="/hr/assessments">Back</Link>
          </Button>
        }
      />
    );
  const qs = a.questionIds.map((id) => db.questions.find((q) => q.id === id)).filter(Boolean) as Question[];
  const chs = a.challengeIds.map((id) => db.challenges.find((c) => c.id === id)).filter(Boolean);
  const counts = (["Aptitude", "Reasoning", "Technical"] as const).map((c) => [c, qs.filter((q) => q.category === c).length] as const);
  const shown = qs.filter((q) => cat === "all" || q.category === cat);
  const results = db.results.filter((r) => r.assessmentId === a.id);
  const draft = a.status === "Draft";
  const activate = async () => {
    setBusy(true);
    const r = await assessmentActions.setStatus(a.id, "Active");
    setBusy(false);
    if (r.ok) toast.success("Assessment activated. Invitations can now be sent from eligible candidates' profiles.");
    else toast.error(r.error);
  };
  const remove = async (q: Question) => {
    setBusy(true);
    const r = await assessmentActions.removeQuestion(a.id, q.id);
    setBusy(false);
    if (r.ok) toast.success(q.source === "generated" ? "Question deleted" : "Question removed (it stays in the bank)");
    else toast.error(r.error);
  };

  return (
    <>
      <Link href="/hr/assessments" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Assessments
      </Link>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{a.name}</h1>
            <StatusBadge value={a.status} />
            <span className="rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground" data-testid="assessment-source">{a.generatedBy}</span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            <Link href={`/hr/jobs/${a.jobId}`} className="hover:text-primary">
              {sel.jobTitle(db, a.jobId)}
            </Link>{" "}
            · {a.questionCount} questions · {a.duration} min · pass {a.passScore}% · created {a.createdAt}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setEdit(true)}>
            <Pencil className="size-4" /> Edit
          </Button>
          {draft && (
            <Button onClick={activate} disabled={busy} data-testid="assessment-activate">
              <CheckCircle2 className="size-4" /> Activate
            </Button>
          )}
        </div>
      </div>
      {draft && (
        <p className="mb-6 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
          Draft: review the questions below. You can correct generated questions or remove any question, then activate the assessment to invite candidates.
        </p>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {counts.map(([c, n]) => (
          <div key={c} className="rounded-xl border bg-card p-4">
            <p className="text-xs text-muted-foreground">{c}</p>
            <p className="mt-1 font-mono text-2xl font-semibold">{n}</p>
          </div>
        ))}
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Coding</p>
          <p className="mt-1 font-mono text-2xl font-semibold">{chs.length}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Results</p>
          <p className="mt-1 font-mono text-2xl font-semibold">{results.length}</p>
          <p className="text-[11px] text-muted-foreground">{results.filter((r) => r.passed).length} passed</p>
        </div>
      </div>

      <Panel
        title="Question preview"
        action={
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <input type="checkbox" checked={showAnswers} onChange={(e) => setShowAnswers(e.target.checked)} /> Show answers
            </label>
            <FilterSelect value={cat} onChange={setCat} options={[{ value: "all", label: "All categories" }, ...counts.filter(([, n]) => n).map(([c]) => ({ value: c, label: c }))]} className="w-40" />
          </div>
        }
      >
        <ol className="space-y-3">
          {shown.map((q) => (
            <li key={q.id} className="rounded-lg border p-3">
              <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span className="font-mono">#{qs.indexOf(q) + 1}</span>
                <span className="rounded bg-muted px-1.5">{q.category}</span>
                <span>{q.difficulty}</span>
                {q.skill && <span className="rounded bg-accent px-1.5 text-accent-foreground">{q.skill}</span>}
                <span>{q.source === "generated" ? "AI-generated" : "Question bank"}</span>
                {draft && (
                  <span className="ml-auto flex gap-1">
                    {q.source === "generated" && (
                      <Button size="icon" variant="ghost" className="size-6" aria-label={`Edit question ${qs.indexOf(q) + 1}`} onClick={() => setEditing(q)} disabled={busy}>
                        <Pencil className="size-3.5" />
                      </Button>
                    )}
                    <Button size="icon" variant="ghost" className="size-6 text-destructive" aria-label={`Remove question ${qs.indexOf(q) + 1}`} onClick={() => remove(q)} disabled={busy || qs.length <= 1}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </span>
                )}
              </div>
              <p className="text-sm font-medium">{q.text}</p>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {(q.options ?? []).map((o, i) => (
                  <li key={i} className={cn("rounded border px-2 py-1 text-xs", showAnswers && i === q.answer && "border-success/40 bg-success/10 font-medium")}>
                    {String.fromCharCode(65 + i)}. {o} {showAnswers && i === q.answer && <CheckCircle2 className="inline size-3 text-success" />}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </Panel>

      {chs.length > 0 && (
        <Panel title="Coding challenges" className="mt-6" action={<SimBadge label="Evaluation simulated" />}>
          <ul className="space-y-3">
            {chs.map((c) =>
              c ? (
                <li key={c.id} className="rounded-lg border p-3">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <Code2 className="size-4 text-primary" /> {c.title} <span className="text-xs text-muted-foreground">{c.difficulty}</span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">{c.description}</p>
                </li>
              ) : null
            )}
          </ul>
        </Panel>
      )}
      <AssessmentFormDialog open={edit} onOpenChange={setEdit} assessment={a} />
      {editing && <QuestionEditor assessmentId={a.id} q={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
