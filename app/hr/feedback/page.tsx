"use client";

import Link from "next/link";
import { useState } from "react";
import { Star } from "lucide-react";
import { EmptyState, FilterSelect, Initials, opts, PageHeader, Panel, StatusBadge } from "@/components/ui-kit";
import { sel, useDb } from "@/lib/mock/store";
import { DEMO_TODAY } from "@/lib/mock/logic";

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} className={`size-3.5 ${i <= Math.round(value) ? "fill-warning text-warning" : "text-muted-foreground/30"}`} />
      ))}
    </span>
  );
}

export default function FeedbackPage() {
  const db = useDb();
  const [rec, setRec] = useState("all");
  const fbs = db.feedbacks.filter((f) => rec === "all" || f.recommendation === rec);
  const pending = db.interviews.filter((i) => i.kind === "Technical" && i.status === "Scheduled").sort((a, b) => a.date.localeCompare(b.date));

  return (
    <>
      <PageHeader
        title="Interview feedback"
        description={`${db.feedbacks.length} scorecards submitted · ${pending.filter((i) => i.date <= DEMO_TODAY).length} overdue · ${pending.filter((i) => i.date > DEMO_TODAY).length} upcoming`}
        actions={<FilterSelect value={rec} onChange={setRec} options={opts("All recommendations", ["Strong Hire", "Hire", "No Hire", "Strong No Hire"])} className="w-48" />}
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          {fbs.length === 0 && <EmptyState text="No scorecards match this filter." />}
          {fbs.map((f) => (
            <div key={f.id} className="rounded-xl border bg-card p-5 shadow-card">
              <div className="flex flex-wrap items-center gap-3">
                <Initials name={sel.candidateName(db, f.candidateId)} />
                <div className="flex-1">
                  <Link href={`/hr/candidates/${f.candidateId}?app=${f.applicationId}`} className="font-medium hover:text-primary">
                    {sel.candidateName(db, f.candidateId)}
                  </Link>
                  <p className="text-xs text-muted-foreground">
                    {f.round} · by {f.interviewer} · {f.submittedAt}
                    {f.updatedAt && ` · edited ${f.updatedAt}`}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono text-xl font-semibold">{f.overall.toFixed(1)}</p>
                  <Stars value={f.overall} />
                </div>
                <StatusBadge value={f.recommendation} />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {f.ratings.map((r) => (
                  <div key={r.skill} className="rounded-lg bg-muted/50 p-2.5">
                    <p className="text-[11px] text-muted-foreground">
                      {r.skill} · {r.score}/5
                    </p>
                    <div className="mt-1 flex gap-0.5">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <span key={i} className={`h-1.5 flex-1 rounded-full ${i <= r.score ? "bg-ai" : "bg-border"}`} />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                <p>
                  <span className="text-xs font-semibold text-success">Strengths</span>
                  <br />
                  {f.strengths || "—"}
                </p>
                <p>
                  <span className="text-xs font-semibold text-destructive">Weaknesses</span>
                  <br />
                  {f.weaknesses || "—"}
                </p>
              </div>
              <p className="mt-3 text-sm text-muted-foreground">“{f.notes}”</p>
            </div>
          ))}
        </div>
        <Panel title="Awaiting feedback">
          {pending.length ? (
            <ul className="space-y-3">
              {pending.map((i) => (
                <li key={i.id} className="text-sm">
                  <p className="font-medium">{sel.candidateName(db, i.candidateId)}</p>
                  <p className="text-xs text-muted-foreground">
                    {i.interviewer} · {i.round} · {i.date} {i.date <= DEMO_TODAY ? <span className="font-medium text-destructive">· overdue</span> : <span>· upcoming</span>}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">All feedback submitted.</p>
          )}
        </Panel>
      </div>
    </>
  );
}
