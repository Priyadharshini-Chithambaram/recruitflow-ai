"use client";

import Link from "next/link";
import { Building2, ChevronRight, Video } from "lucide-react";
import { EmptyState, Initials, PageHeader, StatusBadge } from "@/components/ui-kit";
import { useSession } from "@/components/session";
import { conducts } from "@/lib/hr-round";
import { sel, useDb } from "@/lib/mock/store";
import type { Interview } from "@/lib/mock/types";

export { DEMO_TODAY } from "@/lib/mock/logic";

/** Interviews the signed-in interviewer conducts (technical, and HR interviews they host). */
export function InterviewList({ title, description, filter }: { title: string; description: string; filter: (i: Interview) => boolean }) {
  const db = useDb();
  const user = useSession();
  const rows = db.interviews
    .filter((i) => conducts(i, user))
    .filter(filter)
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return (
    <>
      <PageHeader title={title} description={description} />
      <div className="space-y-3">
        {rows.map((i) => {
          const app = db.applications.find((a) => a.id === i.applicationId);
          return (
            <Link key={i.id} href={`/interviewer/interviews/${i.id}`} className="group flex flex-col gap-3 rounded-xl border bg-card p-4 shadow-card transition hover:border-primary/40 sm:flex-row sm:items-center">
              <div className="flex w-20 shrink-0 flex-row items-baseline gap-2 sm:flex-col sm:gap-0">
                <p className="font-mono text-lg font-semibold">{i.time}</p>
                <p className="text-xs text-muted-foreground">{i.date.slice(5).replace("-", "/")}</p>
              </div>
              <div className="flex flex-1 items-center gap-3">
                <Initials name={sel.candidateName(db, i.candidateId)} />
                <div className="min-w-0">
                  <p className="font-medium">{sel.candidateName(db, i.candidateId)}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {i.round} · {app ? sel.jobTitle(db, app.jobId) : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  {i.mode === "Video" ? <Video className="size-3.5" /> : <Building2 className="size-3.5" />}
                  {i.provider}
                </span>
                <StatusBadge value={i.status === "Scheduled" ? i.feedback : i.status} />
                <ChevronRight className="size-4 text-muted-foreground transition group-hover:translate-x-0.5" />
              </div>
            </Link>
          );
        })}
        {rows.length === 0 && <EmptyState text="Nothing here right now." />}
      </div>
    </>
  );
}
