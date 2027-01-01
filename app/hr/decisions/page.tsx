"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Initials, PageHeader, Panel, StatusBadge } from "@/components/ui-kit";
import { ScheduleInterviewDialog } from "@/components/schedule-dialog";
import { DecisionPanel, HrFeedbackForm, HrFeedbackView } from "@/components/hr-interview";
import { useViewer } from "@/components/session";
import { currentHrInterview, hrRoundState, type HrRoundState } from "@/lib/hr-round";
import { sel, useDb } from "@/lib/mock/store";
import { cn } from "@/lib/utils";

const QUEUE_LABEL: Partial<Record<HrRoundState, string>> = {
  schedule: "To schedule",
  schedule_again: "Cancelled",
  scheduled: "Scheduled",
  feedback_mine: "Your feedback",
  feedback_other: "Awaiting feedback",
  decision_pending: "Decide",
  on_hold: "On hold",
};

export default function DecisionsPage() {
  const db = useDb();
  // AppShell renders pages only after the client session check, so window is available here.
  const [appId, setAppId] = useState(() => (typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("app") ?? "")));
  const viewer = useViewer();
  const [schedule, setSchedule] = useState(false);

  const queue = db.applications.filter((a) => a.stage === "HR Round" || (a.stage === "Technical" && a.status === "On Hold"));
  const decided = db.applications.filter((a) => a.decision).sort((a, b) => (b.decision?.at ?? "").localeCompare(a.decision?.at ?? ""));

  useEffect(() => {
    if (!appId && queue[0]) setAppId(queue[0].id);
  }, [appId, queue]);

  const app = db.applications.find((a) => a.id === appId);

  const c = app ? sel.candidate(db, app.candidateId) : undefined;
  const ivs = app ? sel.interviewsFor(db, app.id) : [];
  const techFb = ivs.filter((i) => i.kind === "Technical").map((i) => sel.feedbackFor(db, i.id)).filter(Boolean);
  const hrIv = app ? currentHrInterview(app, ivs) : undefined;
  const result = app ? sel.resultFor(db, app.id) : undefined;
  const st = app ? hrRoundState(app, ivs, viewer).state : "not_reached";

  return (
    <>
      <PageHeader title="HR interview & final decision" description="The assigned HR interviewer submits the HR feedback; the responsible HR then decides: Selected (→ Offer & Hired), Rejected or On Hold." />
      <div className="grid gap-6 lg:grid-cols-[300px_1fr]">
        <Panel title={`Awaiting decision (${queue.length})`}>
          {queue.length ? (
            <ul className="space-y-1">
              {queue.map((a) => (
                <li key={a.id}>
                  <button onClick={() => setAppId(a.id)} className={cn("flex w-full items-center gap-2.5 rounded-lg p-2 text-left text-sm", a.id === appId ? "bg-accent" : "hover:bg-muted")}>
                    <Initials name={sel.candidateName(db, a.candidateId)} className="size-7 text-[10px]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{sel.candidateName(db, a.candidateId)}</p>
                      <p className="truncate text-xs text-muted-foreground">{sel.jobTitle(db, a.jobId)}</p>
                    </div>
                    <span className="text-[10px] text-muted-foreground">{a.stage === "Technical" ? "On hold" : (QUEUE_LABEL[hrRoundState(a, sel.interviewsFor(db, a.id), viewer).state] ?? "HR round")}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">Nobody is waiting for an HR decision. Candidates arrive here after a positive technical interview.</p>
          )}
        </Panel>

        {app && c ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4 shadow-card">
              <Initials name={c.name} className="size-11" />
              <div className="flex-1">
                <Link href={`/hr/candidates/${c.id}?app=${app.id}`} className="font-semibold hover:text-primary">
                  {c.name}
                </Link>
                <p className="text-xs text-muted-foreground">
                  {sel.jobTitle(db, app.jobId)} · screening {app.match}% · assessment {result ? `${result.overall}%` : "—"}
                </p>
              </div>
              <StatusBadge value={app.stage} />
              <StatusBadge value={app.status} />
            </div>

            <Panel title="Technical interview feedback">
              {techFb.length ? (
                <ul className="space-y-2 text-sm">
                  {techFb.map((fb) =>
                    fb ? (
                      <li key={fb.id} className="rounded-lg border p-3">
                        <p className="font-medium">
                          {fb.interviewer} · {fb.overall}/5 · <StatusBadge value={fb.recommendation} />
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Strengths: {fb.strengths} · Weaknesses: {fb.weaknesses}
                        </p>
                      </li>
                    ) : null
                  )}
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">No technical feedback recorded.</p>
              )}
            </Panel>

            {app.stage === "Technical" && (
              <div className="rounded-xl border border-warning/40 bg-warning/5 p-4 text-sm">
                Technical feedback was not positive, so the candidate is on hold. Reject below, or move them to the HR Round from their profile if you want to continue.
              </div>
            )}

            {app.stage === "HR Round" && (
              <Panel
                title="HR interview"
                action={
                  hrIv && hrIv.status !== "Cancelled" ? (
                    <span className="text-xs text-muted-foreground">
                      {hrIv.date} {hrIv.time} · {hrIv.hostUserId === viewer.id ? "You" : hrIv.interviewer} · {hrIv.provider} · <StatusBadge value={st === "feedback_mine" || st === "feedback_other" ? "Feedback Pending" : hrIv.status} />
                    </span>
                  ) : !app.hrEvaluation ? (
                    <Button size="sm" variant="outline" onClick={() => setSchedule(true)}>
                      <CalendarPlus className="size-4" /> {st === "schedule_again" ? "Schedule HR interview again" : "Schedule HR interview"}
                    </Button>
                  ) : undefined
                }
              >
                {app.hrEvaluation ? (
                  <HrFeedbackView evaluation={app.hrEvaluation} />
                ) : hrIv && hrIv.status !== "Cancelled" ? (
                  <>
                    {st === "feedback_other" && <p className="mb-3 text-xs text-warning">Awaiting HR feedback from {hrIv.interviewer}.</p>}
                    <HrFeedbackForm interview={hrIv} application={app} />
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">{st === "schedule_again" ? `The last HR interview was cancelled${hrIv?.cancelReason ? ` (${hrIv.cancelReason})` : ""}. Schedule a new one.` : "Schedule the HR interview. The HR feedback form opens for the assigned interviewer once it starts."}</p>
                )}
              </Panel>
            )}

            <Panel title="Final decision">
              <DecisionPanel app={app} hrInterview={hrIv} candidateName={c.name} technicalHold={app.stage === "Technical" && app.status === "On Hold"} />
            </Panel>
          </div>
        ) : (
          <EmptyState text="Select a candidate from the queue." />
        )}
      </div>

      <Panel title="Recent decisions" className="mt-6">
        {decided.length ? (
          <ul className="divide-y text-sm">
            {decided.slice(0, 10).map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                <Link href={`/hr/candidates/${a.candidateId}?app=${a.id}`} className="hover:text-primary">
                  {sel.candidateName(db, a.candidateId)} <span className="text-muted-foreground">· {sel.jobTitle(db, a.jobId)}</span>
                </Link>
                <span className="flex items-center gap-2">
                  <StatusBadge value={a.decision?.outcome ?? ""} />
                  <span className="font-mono text-xs text-muted-foreground">{a.decision?.at}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">No decisions yet.</p>
        )}
      </Panel>

      {schedule && app && <ScheduleInterviewDialog open={schedule} onOpenChange={setSchedule} kind="HR" applicationId={app.id} />}
    </>
  );
}
