"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, ChevronRight, ClipboardCheck, Eye, Sparkles, Target, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, EmptyState, FilterSelect, Initials, opts, PageHeader, StatCard, StatusBadge } from "@/components/ui-kit";
import { AssessmentFormDialog } from "@/components/assessment-form";
import { assessmentActions, sel, useDb } from "@/lib/mock/store";
import type { Assessment, AssessmentResult, Invitation } from "@/lib/mock/types";
import { cn } from "@/lib/utils";

/** One row in a job's view: a candidate's invitation to an assessment, or an assessment no one has been invited to yet. */
type Row = { a: Assessment; inv?: Invitation; res?: AssessmentResult };

export default function AssessmentsPage() {
  const db = useDb();
  const [status, setStatus] = useState("all");
  const [jobId, setJobId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Assessment | null>(null);
  const [toDelete, setToDelete] = useState<Assessment | null>(null);
  const list = db.assessments.filter((a) => status === "all" || a.status === status);
  const invited = db.invitations.length;
  const done = db.invitations.filter((i) => i.status === "Completed").length;
  const avg = db.results.length ? Math.round(db.results.reduce((a, r) => a + r.overall, 0) / db.results.length) : 0;

  // One card per job: a job's assessments (auto-generated per candidate, or created by HR) are grouped.
  const jobIds = [...new Set(list.map((a) => a.jobId))];
  const rowsFor = (jid: string): Row[] =>
    list
      .filter((a) => a.jobId === jid)
      .flatMap((a) => {
        const invs = db.invitations.filter((i) => i.assessmentId === a.id).sort((x, y) => y.sentAt.localeCompare(x.sentAt));
        if (!invs.length) return [{ a }];
        return invs.map((inv) => ({ a, inv, res: db.results.find((r) => r.invitationId === inv.id) ?? db.results.find((r) => r.assessmentId === a.id && r.candidateId === inv.candidateId) }));
      });

  const actions = (a: Assessment) => (
    <div className="flex items-center justify-end gap-1">
      <Button size="icon" variant="ghost" className="size-8" asChild title="Preview questions">
        <Link href={`/hr/assessments/${a.id}`} aria-label={`Preview questions of ${a.name}`}>
          <Eye className="size-4" />
        </Link>
      </Button>
      <Button size="icon" variant="ghost" className="size-8 text-destructive hover:text-destructive" title="Delete" aria-label={`Delete ${a.name}`} onClick={() => setToDelete(a)}>
        <Trash2 className="size-4" />
      </Button>
    </div>
  );

  const header = (
    <PageHeader
      title="Assessments"
      description="One assessment per job. Open a job to see each candidate's assessment and score, and preview the questions."
      actions={
        <>
          <Button variant="outline" asChild>
            <Link href="/hr/assessments/results">
              <ClipboardCheck className="size-4" /> Results
            </Link>
          </Button>
          <Button onClick={() => (setEditing(null), setFormOpen(true))}>
            <Sparkles className="size-4" /> Generate assessment
          </Button>
        </>
      }
    />
  );

  const dialogs = (
    <>
      <AssessmentFormDialog open={formOpen} onOpenChange={setFormOpen} assessment={editing} />
      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete ${toDelete?.name}?`}
        description="Assessments that candidates have started or submitted can't be deleted (close them instead). Unstarted invitations are removed with it."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          if (!toDelete) return;
          const r = await assessmentActions.remove(toDelete.id);
          if (r.ok) toast.success("Assessment deleted");
          else toast.error(r.error);
          setToDelete(null);
        }}
      />
    </>
  );

  /* ------------------------------ one job: candidates and scores ------------------------------ */
  if (jobId) {
    const rows = rowsFor(jobId);
    const res = rows.filter((r) => r.res);
    const avgJob = res.length ? Math.round(res.reduce((x, r) => x + (r.res?.overall ?? 0), 0) / res.length) : null;
    return (
      <>
        {header}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => setJobId(null)}>
              <ArrowLeft className="size-4" /> All jobs
            </Button>
            <div>
              <h2 className="text-lg font-semibold">{sel.jobTitle(db, jobId)}</h2>
              <p className="text-xs text-muted-foreground">
                Job assessment · {rows.filter((r) => r.inv).length} candidate(s) · {res.length} completed{avgJob !== null ? ` · avg ${avgJob}%` : ""}
              </p>
            </div>
          </div>
          <FilterSelect value={status} onChange={setStatus} options={opts("All statuses", ["Active", "Draft", "Closed"])} className="w-40" />
        </div>
        {rows.length === 0 ? (
          <EmptyState text="No assessments for this job match this filter." />
        ) : (
          <div className="overflow-x-auto rounded-xl border bg-card shadow-card">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Candidate</th>
                  <th className="px-4 py-3 font-medium">Assessment</th>
                  <th className="px-4 py-3 font-medium">Progress</th>
                  <th className="px-4 py-3 font-medium">Score</th>
                  <th className="px-4 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map(({ a, inv, res: r }) => (
                  <tr key={a.id + (inv?.id ?? "")} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      {inv ? (
                        <Link href={`/hr/candidates/${inv.candidateId}`} className="flex items-center gap-2 font-medium hover:text-primary">
                          <Initials name={sel.candidateName(db, inv.candidateId)} />
                          {sel.candidateName(db, inv.candidateId)}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">No candidate yet</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span>{a.name}</span>
                        <StatusBadge value={a.status} />
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {a.questionCount} questions · {a.duration} min · pass {a.passScore}%
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      {inv ? (
                        <>
                          <StatusBadge value={inv.status} />
                          <p className="mt-0.5 text-[11px] text-muted-foreground">{inv.submittedAt ? `Submitted ${inv.submittedAt}` : `Invited ${inv.sentAt}`}</p>
                        </>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {r ? (
                        <Link href={r.invitationId ? `/hr/assessments/results/${r.invitationId}` : "/hr/assessments/results"} className="flex items-center gap-2 hover:underline">
                          <span className={cn("font-mono font-semibold", r.passed ? "text-success" : "text-destructive")}>{r.overall}%</span>
                          <StatusBadge value={r.passed ? "Passed" : "Failed"} />
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3">{actions(a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {dialogs}
      </>
    );
  }

  /* ------------------------------ all jobs ------------------------------ */
  return (
    <>
      {header}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active assessments" value={db.assessments.filter((a) => a.status === "Active").length} icon={ClipboardCheck} />
        <StatCard label="Invitations sent" value={invited} icon={Users} />
        <StatCard label="Completion rate" value={`${invited ? Math.round((done / invited) * 100) : 0}%`} icon={Target} />
        <StatCard label="Average score" value={`${avg}%`} hint={`${db.results.filter((r) => r.passed).length} passed · ${db.results.filter((r) => !r.passed).length} failed`} />
      </div>
      <div className="mb-4 flex justify-end">
        <FilterSelect value={status} onChange={setStatus} options={opts("All statuses", ["Active", "Draft", "Closed"])} className="w-40" />
      </div>
      {jobIds.length === 0 ? (
        <EmptyState text="No assessments match this filter." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {jobIds.map((jid) => {
            const asms = list.filter((a) => a.jobId === jid);
            const rows = rowsFor(jid);
            const candidates = rows.filter((r) => r.inv).length;
            const completed = rows.filter((r) => r.inv?.status === "Completed").length;
            const scored = rows.filter((r) => r.res);
            const avgJ = scored.length ? Math.round(scored.reduce((x, r) => x + (r.res?.overall ?? 0), 0) / scored.length) : null;
            const pct = candidates ? Math.round((completed / candidates) * 100) : 0;
            const first = asms[0];
            const counts = (["Active", "Draft", "Closed"] as const).map((s) => [s, asms.filter((a) => a.status === s).length] as const).filter(([, n]) => n);
            return (
              <button
                key={jid}
                type="button"
                onClick={() => setJobId(jid)}
                className="group flex flex-col rounded-xl border bg-card p-5 text-left shadow-card transition hover:border-primary/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                data-testid="job-assessment-card"
              >
                <div className="flex w-full items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium group-hover:text-primary">{sel.jobTitle(db, jid)}</p>
                    <p className="text-xs text-muted-foreground">Job assessment · {first.categories.join(", ")}</p>
                  </div>
                  <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-primary" />
                </div>
                <div className="mt-4 grid w-full grid-cols-3 gap-2 text-center">
                  {[
                    ["Candidates", candidates],
                    ["Completed", completed],
                    ["Avg score", avgJ === null ? "—" : `${avgJ}%`],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-muted/50 py-2">
                      <p className="font-mono text-sm font-semibold">{v}</p>
                      <p className="text-[10px] text-muted-foreground">{k}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4 w-full">
                  <div className="mb-1 flex justify-between text-xs">
                    <span>
                      {completed}/{candidates} completed
                    </span>
                    <span className="flex gap-1">
                      {counts.map(([s, n]) => (
                        <span key={s} className="text-muted-foreground">
                          {n} {s.toLowerCase()}
                        </span>
                      ))}
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-ai" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <p className="mt-3 text-[11px] text-muted-foreground">
                  {first.questionCount} questions · {first.duration} min · pass {first.passScore}% · click to see candidates and scores
                </p>
              </button>
            );
          })}
        </div>
      )}
      {dialogs}
    </>
  );
}
