"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Loader2, Minus, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel, ScorePill, StatusBadge } from "@/components/ui-kit";
import { cn } from "@/lib/utils";
import type { ResultRow } from "../page";

type Detail = {
  summary: ResultRow;
  deadlineAt: string | null;
  durationMin: number | null;
  categoryScores: { category: string; total: number; correct: number; incorrect?: number; unanswered?: number; marks?: number; maxMarks?: number; percentage?: number; score?: number }[];
  skillScores: Record<string, number>;
  questions: { id: string; text: string; category: string; difficulty: string; skill: string | null; options: string[]; correctAnswer: number | null; chosen: number | null; outcome: "Correct" | "Incorrect" | "Unanswered" }[];
  coding: { id: string; title: string; code: string; checks: boolean[] }[];
  codingEvaluator: string;
  history: { at: string; actor: string; action: string; target: string }[];
};

/** HR-only: one candidate's attempt with the answer key, category breakdown and audit trail. */
export default function AssessmentResultDetailPage({ params }: { params: Promise<{ invitationId: string }> }) {
  const { invitationId } = use(params);
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/assessment-results/${encodeURIComponent(invitationId)}`, { cache: "no-store" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data.error ?? "Failed to load");
    setD(data);
  }, [invitationId]);
  useEffect(() => void load(), [load]);

  const rescore = async () => {
    setBusy(true);
    const res = await fetch(`/api/assessment-results/${encodeURIComponent(invitationId)}/rescore`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return toast.error(data.error ?? "Re-scoring failed");
    toast.success(`Scored: ${data.percentage}%`);
    void load();
  };

  if (error) return <EmptyState text={error} action={<Link href="/hr/assessments/results" className="text-primary underline">Back to results</Link>} />;
  if (!d)
    return (
      <div className="grid place-items-center py-24 text-muted-foreground">
        <Loader2 className="size-6 animate-spin" />
      </div>
    );
  const s = d.summary;
  return (
    <div className="space-y-6">
      <PageHeader
        title={`${s.candidateName} · ${s.assessmentName}`}
        description={`${s.jobTitle} · link ${s.tokenHint} · invited ${s.invitedAt} (IST)`}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/hr/assessments/results">
                <ArrowLeft className="size-4" /> Results
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href={`/hr/candidates/${s.candidateId}?app=${s.applicationId}`}>Candidate profile</Link>
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Score</p>
          <p className="mt-2 flex items-center gap-2 font-mono text-2xl font-semibold" data-testid="result-score">
            {s.percentage !== null ? `${s.percentage}%` : "—"} {s.passed !== null && <StatusBadge value={s.passed ? "Passed" : "Failed"} />}
          </p>
          <p className="text-xs text-muted-foreground">Pass mark {s.passScore}%</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Marks</p>
          <p className="mt-2 font-mono text-2xl font-semibold">{s.maxMarks !== null ? `${s.obtainedMarks}/${s.maxMarks}` : "—"}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Correct · incorrect · unanswered</p>
          <p className="mt-2 font-mono text-2xl font-semibold">{s.correct !== null ? `${s.correct} · ${s.incorrect} · ${s.unanswered}` : "—"}</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs text-muted-foreground">Status</p>
          <p className="mt-2 flex flex-wrap gap-1.5">
            <StatusBadge value={s.invitationStatus} /> <StatusBadge value={s.attemptStatus} />
          </p>
        </div>
        <div className="rounded-xl border bg-card p-4 text-xs">
          <p className="text-muted-foreground">Timing (IST)</p>
          <p className="mt-2">Started {s.startedAt ?? "—"}</p>
          <p>Submitted {s.submittedAt ?? "—"}</p>
          <p>
            Time taken {s.timeTakenMin !== null ? `${s.timeTakenMin} min` : "—"}
            {d.durationMin ? ` of ${d.durationMin}` : ""}
          </p>
        </div>
      </div>

      {s.scoringError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/5 p-4 text-sm">
          <p>
            <b>Scoring failed:</b> {s.scoringError}. The candidate&apos;s answers are saved.
          </p>
          <Button size="sm" onClick={rescore} disabled={busy}>
            <RefreshCw className="size-4" /> Re-score
          </Button>
        </div>
      )}

      <Panel title="Category performance">
        {d.categoryScores.length ? (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr>
                <th className="py-2">Category</th>
                <th>Questions</th>
                <th>Correct</th>
                <th>Incorrect</th>
                <th>Unanswered</th>
                <th>Marks</th>
                <th>Score</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {d.categoryScores.map((c) => (
                <tr key={c.category}>
                  <td className="py-2 font-medium">{c.category}</td>
                  <td className="font-mono text-xs">{c.total}</td>
                  <td className="font-mono text-xs">{c.correct}</td>
                  <td className="font-mono text-xs">{c.incorrect ?? "—"}</td>
                  <td className="font-mono text-xs">{c.unanswered ?? "—"}</td>
                  <td className="font-mono text-xs">{c.maxMarks !== undefined ? `${c.marks}/${c.maxMarks}` : "—"}</td>
                  <td>
                    <ScorePill value={c.percentage ?? c.score ?? 0} threshold={s.passScore} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyState text="No score yet." />
        )}
        {s.seeded && <p className="mt-3 text-xs text-muted-foreground">Sample result — per-question answers are not available for seeded records.</p>}
      </Panel>

      {d.questions.length > 0 && (
        <Panel title="Answers (HR only — includes the answer key)">
          <ol className="space-y-4">
            {d.questions.map((q, i) => (
              <li key={q.id} className="rounded-xl border p-4" data-testid="review-question">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-medium">
                    {i + 1}. {q.text}
                  </p>
                  <StatusBadge value={q.outcome === "Correct" ? "Passed" : q.outcome === "Incorrect" ? "Failed" : "Pending"} />
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {q.category} · {q.difficulty}
                  {q.skill ? ` · ${q.skill}` : ""} · {q.outcome}
                </p>
                <ul className="mt-2 space-y-1 text-sm">
                  {q.options.map((o, oi) => (
                    <li key={oi} className={cn("flex items-center gap-2 rounded-md px-2 py-1", oi === q.correctAnswer && "bg-success/10", oi === q.chosen && oi !== q.correctAnswer && "bg-destructive/10")}>
                      {oi === q.correctAnswer ? <Check className="size-3.5 text-success" /> : oi === q.chosen ? <X className="size-3.5 text-destructive" /> : <Minus className="size-3.5 text-muted-foreground/40" />}
                      <span className="font-mono text-xs">{String.fromCharCode(65 + oi)}</span> {o}
                      {oi === q.chosen && <span className="ml-auto text-[11px] text-muted-foreground">candidate&apos;s answer</span>}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        </Panel>
      )}

      {d.coding.length > 0 && (
        <Panel title="Coding submissions (heuristic check — code was not executed)">
          {d.coding.map((c) => (
            <div key={c.id} className="mb-4 last:mb-0">
              <p className="text-sm font-medium">
                {c.title} · {c.checks.filter(Boolean).length}/{c.checks.length} checks passed
              </p>
              <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-navy p-3 font-mono text-xs text-navy-foreground">{c.code}</pre>
            </div>
          ))}
        </Panel>
      )}

      <Panel title="Audit history">
        {d.history.length ? (
          <ul className="divide-y text-sm">
            {d.history.map((h, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <b>{h.action}</b> · {h.target}
                </span>
                <span className="text-xs text-muted-foreground">
                  {h.actor} · {h.at}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState text="No audit entries." />
        )}
      </Panel>
    </div>
  );
}
