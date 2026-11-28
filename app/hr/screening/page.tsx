"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, FilterSelect, Initials, PageHeader, SimBadge, StatusBadge } from "@/components/ui-kit";
import { applicationActions, sel, useDb } from "@/lib/mock/store";
import { SCREENING_THRESHOLD } from "@/lib/mock/logic";
import { cn } from "@/lib/utils";
import { inviteDisplay } from "@/lib/invite-status";

export default function ScreeningPage() {
  const db = useDb();
  const jobs = db.jobs.filter((j) => j.status !== "Archived");
  const [job, setJob] = useState(jobs.find((j) => j.status === "Active")?.id ?? jobs[0]?.id ?? "");
  const [view, setView] = useState("all");
  const [running, setRunning] = useState(false);
  const apps = sel.appsForJob(db, job).sort((a, b) => b.match - a.match);
  const pending = apps.filter((a) => a.stage === "Applied" || !a.screening);
  const rows = apps.filter((a) => (view === "all" ? true : view === "pending" ? !a.screening : a.screening?.decision === view));

  // Automated resume matching is delivered with the AI increment; the server returns 501 until then.
  const runAll = async () => {
    if (!pending.length) return;
    setRunning(true);
    const r = await applicationActions.runScreening(pending[0].id);
    setRunning(false);
    if (!r.ok) toast.error(r.error);
  };
  void runAll;

  return (
    <>
      <PageHeader
        title="Resume screening"
        description={`When AI resume matching is enabled, resumes will be scored against the job's requirements (≥ ${SCREENING_THRESHOLD}% → assessment). Until then no score is recorded — review resumes and move applications manually from the profile.`}
        actions={
          <>
            <FilterSelect value={job} onChange={setJob} options={jobs.map((j) => ({ value: j.id, label: j.title }))} className="w-52" />
            <Button disabled title="Available when AI resume matching is enabled">
              {running ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />} Screen {pending.length} pending (not available yet)
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {[
          ["all", `All (${apps.length})`],
          ["pending", `Not screened (${apps.filter((a) => !a.screening).length})`],
          ["Eligible", `Eligible (${apps.filter((a) => a.screening?.decision === "Eligible").length})`],
          ["Rejected", `Below threshold (${apps.filter((a) => a.screening?.decision === "Rejected").length})`],
        ].map(([v, l]) => (
          <button key={v} onClick={() => setView(v ?? "all")} className={cn("rounded-full border px-3 py-1 text-xs font-medium", view === v ? "border-primary bg-ai text-primary-foreground" : "bg-card hover:border-primary/40")}>
            {l}
          </button>
        ))}
        <span className="ml-auto">
          <SimBadge label="Seeded scores are sample data" />
        </span>
      </div>
      <div className="grid gap-3">
        {rows.map((a, i) => {
          const c = sel.candidate(db, a.candidateId);
          if (!c) return null;
          const s = a.screening;
          const inv = s ? inviteDisplay(a, sel.invitationsFor(db, a.id)) : null;
          return (
            <div key={a.id} className={cn("flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-card sm:flex-row sm:items-center", running && !s && "animate-pulse")}>
              <span className="hidden w-6 font-mono text-sm text-muted-foreground sm:block">#{i + 1}</span>
              <div className="flex flex-1 items-center gap-3">
                <Initials name={c.name} />
                <div className="min-w-0">
                  <Link href={`/hr/candidates/${c.id}?app=${a.id}`} className="font-medium hover:text-primary">
                    {c.name}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {c.designation} · {c.experience} yrs
                  </p>
                  {s ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {s.matchedSkills.map((x) => (
                        <span key={x} className="rounded bg-success/10 px-1.5 py-0.5 text-[11px] text-success">
                          ✓ {x}
                        </span>
                      ))}
                      {s.missingSkills.map((x) => (
                        <span key={x} className="rounded bg-destructive/10 px-1.5 py-0.5 text-[11px] text-destructive">
                          ✕ {x}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-muted-foreground">Awaiting screening</p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-4">
                {s ? (
                  <div className="text-right">
                    <p className={cn("font-mono text-2xl font-semibold", s.decision === "Eligible" ? "text-success" : "text-destructive")}>{s.score}%</p>
                    <p className="text-[11px] text-muted-foreground">{s.decision === "Eligible" ? "Eligible for assessment" : `Below ${SCREENING_THRESHOLD}%`}</p>
                    {inv && (
                      <p className="mt-1 flex items-center justify-end gap-1 text-[11px] text-muted-foreground" title={inv.reason} data-testid="screening-invite-status">
                        Invitation <StatusBadge value={inv.label} />
                      </p>
                    )}
                  </div>
                ) : (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/hr/candidates/${c.id}?app=${a.id}`}>Review manually</Link>
                  </Button>
                )}
                <StatusBadge value={a.stage} />
              </div>
            </div>
          );
        })}
        {rows.length === 0 && <EmptyState text="No applications in this view." />}
      </div>
    </>
  );
}
