"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ClipboardCheck, Eye, MoreHorizontal, Pencil, Sparkles, Target, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ConfirmDialog, EmptyState, FilterSelect, opts, PageHeader, StatCard, StatusBadge } from "@/components/ui-kit";
import { AssessmentFormDialog } from "@/components/assessment-form";
import { assessmentActions, sel, useDb } from "@/lib/mock/store";
import type { Assessment } from "@/lib/mock/types";

export default function AssessmentsPage() {
  const db = useDb();
  const [status, setStatus] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Assessment | null>(null);
  const [toDelete, setToDelete] = useState<Assessment | null>(null);
  const list = db.assessments.filter((a) => status === "all" || a.status === status);
  const invited = db.invitations.length;
  const done = db.invitations.filter((i) => i.status === "Completed").length;
  const avg = db.results.length ? Math.round(db.results.reduce((a, r) => a + r.overall, 0) / db.results.length) : 0;
  const changeStatus = async (a: Assessment, s: Assessment["status"]) => {
    const r = await assessmentActions.setStatus(a.id, s);
    if (r.ok) toast.success(s === "Active" ? "Activated" : s === "Closed" ? "Closed" : "Moved back to Draft");
    else toast.error(r.error);
  };

  return (
    <>
      <PageHeader
        title="Assessments"
        description="Assessments built from each job description, by AI or from the question bank. New ones start as Drafts for review. Pass mark 70%."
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
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Active assessments" value={db.assessments.filter((a) => a.status === "Active").length} icon={ClipboardCheck} />
        <StatCard label="Invitations sent" value={invited} icon={Users} />
        <StatCard label="Completion rate" value={`${invited ? Math.round((done / invited) * 100) : 0}%`} icon={Target} />
        <StatCard label="Average score" value={`${avg}%`} hint={`${db.results.filter((r) => r.passed).length} passed · ${db.results.filter((r) => !r.passed).length} failed`} />
      </div>
      <div className="mb-4 flex justify-end">
        <FilterSelect value={status} onChange={setStatus} options={opts("All statuses", ["Active", "Draft", "Closed"])} className="w-40" />
      </div>
      {list.length === 0 ? (
        <EmptyState text="No assessments match this filter." />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => {
            const invs = db.invitations.filter((i) => i.assessmentId === a.id);
            const res = db.results.filter((r) => r.assessmentId === a.id);
            const completed = invs.filter((i) => i.status === "Completed").length;
            const pct = invs.length ? Math.round((completed / invs.length) * 100) : 0;
            const avgA = res.length ? Math.round(res.reduce((x, r) => x + r.overall, 0) / res.length) : null;
            return (
              <div key={a.id} className="flex flex-col rounded-xl border bg-card p-5 shadow-card transition hover:border-primary/30">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <Link href={`/hr/assessments/${a.id}`} className="font-medium hover:text-primary">
                      {a.name}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {sel.jobTitle(db, a.jobId)} · {a.categories.join(", ")}
                    </p>
                    <p className="text-[11px] text-muted-foreground" data-testid="assessment-source">{a.generatedBy}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <StatusBadge value={a.status} />
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="icon" variant="ghost" className="size-7" aria-label={`Actions for ${a.name}`}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem asChild>
                          <Link href={`/hr/assessments/${a.id}`}>
                            <Eye className="size-4" /> Preview questions
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => (setEditing(a), setFormOpen(true))}>
                          <Pencil className="size-4" /> Edit
                        </DropdownMenuItem>
                        {a.status !== "Active" && <DropdownMenuItem onClick={() => changeStatus(a, "Active")}>Activate</DropdownMenuItem>}
                        {a.status === "Active" && <DropdownMenuItem onClick={() => changeStatus(a, "Closed")}>Close</DropdownMenuItem>}
                        {a.status !== "Draft" && <DropdownMenuItem onClick={() => changeStatus(a, "Draft")}>Back to Draft</DropdownMenuItem>}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setToDelete(a)}>
                          <Trash2 className="size-4" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  {[
                    ["Questions", a.questionCount],
                    ["Minutes", a.duration],
                    ["Pass", `${a.passScore}%`],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-muted/50 py-2">
                      <p className="font-mono text-sm font-semibold">{v}</p>
                      <p className="text-[10px] text-muted-foreground">{k}</p>
                    </div>
                  ))}
                </div>
                <div className="mt-4">
                  <div className="mb-1 flex justify-between text-xs">
                    <span>
                      {completed}/{invs.length} completed
                    </span>
                    <span className="font-mono text-muted-foreground">{avgA === null ? "no results" : `avg ${avgA}%`}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-ai" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <p className="mt-3 text-[11px] text-muted-foreground">Invites are sent from an eligible candidate&apos;s profile (screening ≥ 70%).</p>
              </div>
            );
          })}
        </div>
      )}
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
}
