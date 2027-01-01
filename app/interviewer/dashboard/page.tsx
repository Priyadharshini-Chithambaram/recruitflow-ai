"use client";

import Link from "next/link";
import { CalendarCheck, Clock, FileText, Star, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Initials, PageHeader, Panel, StatCard, StatusBadge } from "@/components/ui-kit";
import { JobApprovalsInbox } from "@/components/job-approval";
import { useSession } from "@/components/session";
import { sel, useDb } from "@/lib/mock/store";
import { conducts } from "@/lib/hr-round";
import { DEMO_TODAY, addDaysISO } from "@/lib/mock/logic";

export default function InterviewerDashboard() {
  const db = useDb();
  const user = useSession();
  const me = user.interviewerId ?? "";
  const mine = db.interviews.filter((i) => conducts(i, user)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const upcoming = mine.filter((i) => i.status === "Scheduled" && i.date >= DEMO_TODAY);
  const pending = mine.filter((i) => i.status === "Scheduled" && i.date <= DEMO_TODAY);
  const fbs = db.feedbacks.filter((f) => f.interviewerId === me);
  const weekEnd = addDaysISO(DEMO_TODAY, 7);
  const stats = [
    { label: "Today's interviews", value: mine.filter((i) => i.date === DEMO_TODAY && i.status !== "Cancelled").length, icon: CalendarCheck },
    { label: "Next 7 days", value: upcoming.filter((i) => i.date <= weekEnd).length, icon: Clock },
    { label: "Pending feedback", value: pending.length, icon: FileText },
    { label: "Avg. rating given", value: fbs.length ? (fbs.reduce((a, f) => a + f.overall, 0) / fbs.length).toFixed(1) : "—", icon: Star },
  ];

  return (
    <>
      <PageHeader
        title={`Hi ${user.name.split(" ")[0]}`}
        description="Your interview workspace. You only see interviews assigned to you."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/interviewer/availability">Availability</Link>
            </Button>
            <Button asChild>
              <Link href="/interviewer/interviews">My interviews</Link>
            </Button>
          </>
        }
      />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {stats.map((s) => (
          <StatCard key={s.label} label={s.label} value={s.value} icon={s.icon} />
        ))}
      </div>
      {/* shown only to approvers (permission on, or requests assigned) */}
      <JobApprovalsInbox className="mt-6" />

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Needs your feedback">
          {pending.length ? (
            <ul className="divide-y">
              {pending.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-3">
                    <Initials name={sel.candidateName(db, i.candidateId)} />
                    <div>
                      <p className="text-sm font-medium">{sel.candidateName(db, i.candidateId)}</p>
                      <p className="text-xs text-muted-foreground">
                        {i.round} · {i.date} at {i.time}
                      </p>
                    </div>
                  </div>
                  <Button size="sm" asChild>
                    <Link href={`/interviewer/interviews/${i.id}`}>Submit feedback</Link>
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState text="No feedback pending." />
          )}
        </Panel>
        <Panel title="Upcoming">
          {upcoming.length ? (
            <ul className="divide-y">
              {upcoming.slice(0, 6).map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-3">
                    <Initials name={sel.candidateName(db, i.candidateId)} />
                    <div>
                      <p className="text-sm font-medium">{sel.candidateName(db, i.candidateId)}</p>
                      <p className="text-xs text-muted-foreground">
                        {i.round} · {i.date} at {i.time} · {i.provider}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge value={i.status} />
                    <Button size="sm" variant="outline" asChild>
                      <Link href={`/interviewer/interviews/${i.id}`}>
                        <Video className="size-4" /> Open
                      </Link>
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState text="No upcoming interviews." />
          )}
        </Panel>
      </div>
    </>
  );
}
