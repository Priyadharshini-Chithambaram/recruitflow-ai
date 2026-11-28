"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog, EmptyState, Field, FilterSelect, opts, PageHeader, Pager, StatusBadge, usePaged } from "@/components/ui-kit";
import { questionActions, useDb } from "@/lib/mock/store";
import type { Question } from "@/lib/mock/types";

const cats = ["Aptitude", "Reasoning", "Technical", "HR", "Design"];
const toO = (a: string[]) => a.map((v) => ({ value: v, label: v }));
const blank = { text: "", category: "Technical" as Question["category"], difficulty: "Medium" as Question["difficulty"], skill: "", options: ["", "", "", ""], answer: 0 };

export default function QuestionsPage() {
  const db = useDb();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("all");
  const [diff, setDiff] = useState("all");
  const [source, setSource] = useState("bank");
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [toDelete, setToDelete] = useState<Question | null>(null);
  const rows = db.questions.filter(
    (x) => x.text.toLowerCase().includes(q.toLowerCase()) && (cat === "all" || x.category === cat) && (diff === "all" || x.difficulty === diff) && (source === "all" || x.source === source)
  );
  const paged = usePaged(rows, 20);
  const usedBy = (id: string) => db.assessments.filter((a) => a.questionIds.includes(id)).length;

  const save = async () => {
    const e: Record<string, string> = {};
    if (draft.text.trim().length < 10) e.text = "At least 10 characters";
    if (draft.options.some((o) => !o.trim())) e.options = "Fill all four options";
    else if (new Set(draft.options.map((o) => o.trim().toLowerCase())).size < 4) e.options = "Options must be distinct";
    setErrors(e);
    if (Object.keys(e).length) return;
    const r = await questionActions.create({ text: draft.text.trim(), category: draft.category, difficulty: draft.difficulty, options: draft.options.map((o) => o.trim()), answer: draft.answer, skill: draft.skill.trim() || undefined });
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setOpen(false);
    setDraft(blank);
    toast.success("Question added to the bank");
  };

  return (
    <>
      <PageHeader
        title="Question bank"
        description={`${db.questions.filter((x) => x.source === "bank").length} curated questions · ${db.questions.filter((x) => x.source === "generated").length} AI-generated for assessments`}
        actions={
          <Button onClick={() => (setDraft(blank), setErrors({}), setOpen(true))}>
            <Plus className="size-4" /> Add question
          </Button>
        }
      />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search questions" className="bg-card pl-9" />
        </div>
        <div className="grid grid-cols-3 gap-2 sm:flex">
          <FilterSelect
            value={source}
            onChange={setSource}
            options={[
              { value: "bank", label: "Curated bank" },
              { value: "generated", label: "AI-generated" },
              { value: "all", label: "All sources" },
            ]}
            className="sm:w-40"
          />
          <FilterSelect value={cat} onChange={setCat} options={opts("All categories", cats)} className="sm:w-40" />
          <FilterSelect value={diff} onChange={setDiff} options={opts("All levels", ["Easy", "Medium", "Hard"])} className="sm:w-36" />
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {paged.slice.map((x) => {
          const used = usedBy(x.id);
          return (
            <div key={x.id} className="group flex flex-col rounded-xl border bg-card p-4 shadow-card transition hover:border-primary/30">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-mono text-muted-foreground">{x.id}</span>
                <span className="rounded-md bg-accent px-1.5 py-0.5 text-accent-foreground">{x.category}</span>
                {x.skill && <span className="rounded-md border px-1.5 py-0.5">{x.skill}</span>}
                {x.source === "generated" && <span className="rounded-md border border-primary/30 px-1.5 py-0.5 text-primary">AI-generated</span>}
                <span className="ml-auto">
                  <StatusBadge value={x.difficulty} />
                </span>
              </div>
              <p className="mt-3 flex-1 text-sm font-medium">{x.text}</p>
              {x.options && (
                <ol className="mt-3 grid grid-cols-2 gap-1.5 text-xs">
                  {x.options.map((o, i) => (
                    <li key={i} className={`rounded-md border px-2 py-1 ${i === x.answer ? "border-success/40 bg-success/10" : ""}`}>
                      {String.fromCharCode(65 + i)}. {o}
                    </li>
                  ))}
                </ol>
              )}
              <div className="mt-3 flex items-center justify-between">
                <span className="text-[11px] text-muted-foreground">{used ? `Used in ${used} assessment(s)` : "Not used"}</span>
                <Button size="sm" variant="ghost" disabled={used > 0} title={used ? "Questions used by an assessment can't be deleted" : undefined} onClick={() => setToDelete(x)}>
                  <Trash2 className="size-4 text-destructive" /> Delete
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      {rows.length === 0 && <EmptyState text="No questions match your filters." />}
      <Pager {...paged} />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>New MCQ question</DialogTitle>
            <DialogDescription>Added to the curated bank. Tag a skill so it can feed skill-confidence scoring.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Question *" error={errors.text}>
              <Textarea rows={3} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
            </Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Category">
                <FilterSelect value={draft.category} onChange={(v) => setDraft({ ...draft, category: v as Question["category"] })} options={toO(cats)} />
              </Field>
              <Field label="Level">
                <FilterSelect value={draft.difficulty} onChange={(v) => setDraft({ ...draft, difficulty: v as Question["difficulty"] })} options={toO(["Easy", "Medium", "Hard"])} />
              </Field>
              <Field label="Skill tag">
                <Input value={draft.skill} onChange={(e) => setDraft({ ...draft, skill: e.target.value })} placeholder="e.g. React" />
              </Field>
            </div>
            <div className="space-y-2">
              <p className="text-sm font-medium">Options * (select the correct one)</p>
              {draft.options.map((o, i) => (
                <label key={i} className="flex items-center gap-2">
                  <input type="radio" name="answer" checked={draft.answer === i} onChange={() => setDraft({ ...draft, answer: i })} aria-label={`Option ${i + 1} is correct`} />
                  <Input value={o} placeholder={`Option ${String.fromCharCode(65 + i)}`} onChange={(e) => setDraft({ ...draft, options: draft.options.map((x, j) => (j === i ? e.target.value : x)) })} />
                </label>
              ))}
              {errors.options && <p className="text-xs text-destructive">{errors.options}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={save}>Save question</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title="Delete question?"
        description={toDelete?.text}
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!toDelete) return;
          const r = await questionActions.remove(toDelete.id);
          if (r.ok) toast("Question deleted");
          else toast.error(r.error);
          setToDelete(null);
        }}
      />
    </>
  );
}
