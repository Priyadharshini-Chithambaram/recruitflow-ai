"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, FilterSelect, PageHeader, Panel, ScorePill, StatCard, StatusBadge } from "@/components/ui-kit";
import { useDb } from "@/lib/mock/store";
import { cn } from "@/lib/utils";

export type ResultRow = {
  invitationId: string;
  tokenHint: string;
  candidateId: string;
  candidateName: string;
  applicationId: string;
  jobId: string;
  jobTitle: string;
  assessmentId: string;
  assessmentName: string;
  invitationStatus: string;
  attemptStatus: string;
  invitedAt: string;
  startedAt: string | null;
  submittedAt: string | null;
  timeTakenMin: number | null;
  obtainedMarks: number | null;
  maxMarks: number | null;
  percentage: number | null;
  passScore: number;
  passed: boolean | null;
  correct: number | null;
  incorrect: number | null;
  unanswered: number | null;
  scoringError: string | null;
  seeded: boolean;
};

const STATUSES = ["Pending", "Sent", "Started", "Completed", "Expired", "Revoked"];

/** Server-side results: invitations with attempt status and score, filtered and sorted by the API. */
export default function AssessmentResultsPage() {
  const db = useDb();
  const [job, setJob] = useState("all");
  const [assessment, setAssessment] = useState("all");
  const [outcome, setOutcome] = useState("all");
  const [status, setStatus] = useState("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState("invited:desc");
  const [rows, setRows] = useState<ResultRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [s, dir] = sort.split(":");
    const p = new URLSearchParams({ sort: s, dir });
    if (job !== "all") p.set("jobId", job);
    if (assessment !== "all") p.set("assessmentId", assessment);
    if (outcome !== "all") p.set("outcome", outcome);
    if (status !== "all") p.set("status", status);
    if (q.trim()) p.set("q", q.trim());
    try {
      const res = await fetch(`/api/assessment-results?${p}`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to load results");
      setRows(data);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [job, assessment, outcome, status, q, sort]);

  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const scored = (rows ?? []).filter((r) => r.passed !== null);
  const assessments = db.assessments.filter((a) => job === "all" || a.jobId === job);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Assessment results"
        description="Invitations, attempts and server-calculated scores. Times are IST."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/hr/assessments">
                <ArrowLeft className="size-4" /> Assessments
              </Link>
            </Button>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              {loading ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Refresh
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Invitations" value={rows?.length ?? "—"} />
        <StatCard label="In progress" value={rows ? rows.filter((r) => r.attemptStatus === "In Progress").length : "—"} />
        <StatCard label="Scored" value={rows ? scored.length : "—"} hint={rows ? `${scored.filter((r) => r.passed).length} passed · ${scored.filter((r) => !r.passed).length} failed` : undefined} />
        <StatCard label="Average score" value={scored.length ? `${Math.round(scored.reduce((a, r) => a + (r.percentage ?? 0), 0) / scored.length)}%` : "—"} />
      </div>
      <Panel>
        <div className="mb-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          <Input placeholder="Search candidate…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search candidate" className="lg:col-span-2" />
          <FilterSelect value={job} onChange={(v) => (setJob(v), setAssessment("all"))} options={[{ value: "all", label: "All jobs" }, ...db.jobs.map((j) => ({ value: j.id, label: j.title }))]} />
          <FilterSelect value={assessment} onChange={setAssessment} options={[{ value: "all", label: "All assessments" }, ...assessments.map((a) => ({ value: a.id, label: a.name }))]} />
          <FilterSelect
            value={outcome}
            onChange={setOutcome}
            options={[
              { value: "all", label: "Any outcome" },
              { value: "passed", label: "Passed" },
              { value: "failed", label: "Failed" },
              { value: "pending", label: "No result yet" },
            ]}
          />
          <FilterSelect value={status} onChange={setStatus} options={[{ value: "all", label: "Any invitation status" }, ...STATUSES.map((s) => ({ value: s, label: s }))]} />
        </div>
        <div className="mb-3 flex justify-end">
          <FilterSelect
            value={sort}
            onChange={setSort}
            className="w-56"
            options={[
              { value: "invited:desc", label: "Newest invitations" },
              { value: "submitted:desc", label: "Recently submitted" },
              { value: "score:desc", label: "Highest score" },
              { value: "score:asc", label: "Lowest score" },
              { value: "name:asc", label: "Candidate A–Z" },
            ]}
          />
        </div>
        {error ? (
          <EmptyState text={error} />
        ) : !rows ? (
          <div className="grid place-items-center py-12 text-muted-foreground">
            <Loader2 className="size-5 animate-spin" />
          </div>
        ) : rows.length === 0 ? (
          <EmptyState text="No invitations match these filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm" data-testid="results-table">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="py-2">Candidate</th>
                  <th>Job · Assessment</th>
                  <th>Invitation</th>
                  <th>Attempt</th>
                  <th>Started</th>
                  <th>Submitted</th>
                  <th>Time</th>
                  <th>Marks</th>
                  <th>Score</th>
                  <th>C / I / U</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((r) => (
                  <tr key={r.invitationId} className="align-top">
                    <td className="py-2.5">
                      <Link href={`/hr/assessments/results/${r.invitationId}`} className="font-medium text-primary underline-offset-2 hover:underline">
                        {r.candidateName}
                      </Link>
                      <p className="font-mono text-[11px] text-muted-foreground">{r.tokenHint}</p>
                    </td>
                    <td>
                      <p>{r.jobTitle}</p>
                      <p className="text-xs text-muted-foreground">{r.assessmentName}</p>
                    </td>
                    <td>
                      <StatusBadge value={r.invitationStatus} />
                    </td>
                    <td>
                      <StatusBadge value={r.attemptStatus} />
                      {r.scoringError && <p className="mt-1 text-[11px] text-destructive">Scoring failed</p>}
                    </td>
                    <td className="text-xs">{r.startedAt ?? "—"}</td>
                    <td className="text-xs">{r.submittedAt ?? "—"}</td>
                    <td className="font-mono text-xs">{r.timeTakenMin !== null ? `${r.timeTakenMin} min` : "—"}</td>
                    <td className="font-mono text-xs">{r.maxMarks !== null ? `${r.obtainedMarks}/${r.maxMarks}` : "—"}</td>
                    <td>
                      {r.percentage !== null ? (
                        <span className="flex items-center gap-1.5">
                          <ScorePill value={r.percentage} threshold={r.passScore} />
                          <span className={cn("text-xs", r.passed ? "text-success" : "text-destructive")}>{r.passed ? "Pass" : "Fail"}</span>
                        </span>
                      ) : (
                        "—"
                      )}
                      {r.seeded && <p className="text-[11px] text-muted-foreground">Sample data</p>}
                    </td>
                    <td className="font-mono text-xs">{r.correct !== null ? `${r.correct} / ${r.incorrect} / ${r.unanswered}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
