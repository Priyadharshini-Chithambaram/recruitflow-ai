"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarClock, ExternalLink, Loader2, Video, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CancelInterviewDialog, RescheduleDialog } from "@/components/schedule-dialog";
import { EmptyState, Panel, StatusBadge } from "@/components/ui-kit";
import { DecisionPanel, HrFeedbackForm } from "@/components/hr-interview";
import { useViewer } from "@/components/session";
import { api, errorMessage } from "@/lib/api-client";
import { listStatusOf } from "@/lib/hr-round";
import { useDb } from "@/lib/mock/store";
import type { Application, Feedback, FinalDecision, HrEvaluation, Interview } from "@/lib/mock/types";
import { SCHEDULING_TZ_LABEL } from "@/lib/scheduling";

type Detail = {
  interview: Interview;
  candidate: { id: string; name: string; email?: string };
  job: { id: string; title: string };
  application: { id: string; stage: Application["stage"]; status: string; hrEvaluation?: HrEvaluation | null; decision?: FinalDecision | null };
  events: { at: string; action: string; actor: string; note: string; from: string | null; to: string | null }[];
  feedback: Feedback | null;
  emails: { to: string; subject: string; status: string; error: string | null; at: string; kind: string | null }[];
  scorecard: { canSubmit: boolean; reason: string | null };
};

const MEETING_STATUS: Record<string, string> = {
  none: "No online meeting",
  manual: "Link entered by HR",
  created: "Created automatically",
  updated: "Updated automatically",
  cancelled: "Removed from the provider",
  cancel_failed: "Couldn't be removed from the provider: delete it there",
};

export default function HrInterviewDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resched, setResched] = useState<Interview | null>(null);
  const [cancel, setCancel] = useState<Interview | null>(null);
  const viewer = useViewer();
  const db = useDb();
  const load = useCallback(() => {
    api<Detail>(`/api/interviews/${id}`)
      .then((d) => (setData(d), setError(null)))
      .catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  if (error) return <EmptyState text={error} action={<Button asChild variant="outline"><Link href="/hr/calendar">Calendar</Link></Button>} />;
  if (!data)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading…
      </p>
    );
  const iv = data.interview;
  const fb = data.feedback;
  const hr = iv.kind === "HR";
  const mine = hr && iv.hostUserId === viewer.id;
  const responsible = hr && (viewer.role === "admin" || iv.responsibleUserId === viewer.id);
  // HR interviews: the responsible HR, the assigned HR or an admin may change it (the server checks again)
  const canManage = !hr || responsible || mine;
  const started = !!iv.startsAt && Date.parse(iv.startsAt) <= Date.now();
  const listStatus = listStatusOf(iv);
  const storeApp = db.applications.find((a) => a.id === data.application.id);
  const evaluation = data.application.hrEvaluation ?? undefined;

  return (
    <>
      <Link href={`/hr/candidates/${data.candidate.id}?app=${data.application.id}`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> {data.candidate.name}
      </Link>
      <div className="mb-6 flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-card sm:flex-row sm:items-center">
        <div className="flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
            {iv.round} <StatusBadge value={listStatus} />
            <span className="rounded-full border px-2 py-0.5 text-[11px] font-medium text-muted-foreground">{hr ? "HR" : "Technical"}</span>
          </h1>
          <p className="text-sm text-muted-foreground">
            {data.candidate.name} · {data.job.title} · with {mine ? "You" : iv.interviewer}
          </p>
          <p className="text-sm text-muted-foreground">
            {iv.date} at {iv.time} {SCHEDULING_TZ_LABEL} · {iv.duration} min · {iv.provider}
          </p>
          {iv.rescheduledFrom && <p className="text-xs text-muted-foreground">Rescheduled from {iv.rescheduledFrom}</p>}
          {iv.cancelReason && <p className="text-xs text-muted-foreground">Cancelled: {iv.cancelReason}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {iv.status === "Scheduled" && iv.meetingLink && (
            <Button asChild variant="outline">
              <a href={iv.meetingLink} target="_blank" rel="noopener noreferrer">
                <Video className="size-4" /> Join <ExternalLink className="size-3.5" />
              </a>
            </Button>
          )}
          {iv.status === "Scheduled" && canManage && !(hr && started) && (
            <Button variant="outline" onClick={() => setResched(iv)}>
              <CalendarClock className="size-4" /> {hr && responsible ? "Reschedule / Reassign" : "Reschedule"}
            </Button>
          )}
          {iv.status === "Scheduled" && canManage && (
            <>
              <Button variant="outline" className="text-destructive" onClick={() => setCancel(iv)}>
                <XCircle className="size-4" /> Cancel
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-6">
          {hr && (
            <Panel title="HR interview feedback">
              {listStatus === "Feedback Pending" && !mine && <p className="mb-3 text-xs text-warning">Awaiting HR feedback from {iv.interviewer}.</p>}
              <HrFeedbackForm interview={iv} application={{ stage: data.application.stage, hrEvaluation: evaluation }} onSubmitted={load} />
            </Panel>
          )}
          {hr && evaluation && storeApp && (
            <Panel title="Final hiring decision">
              <DecisionPanel app={storeApp} hrInterview={iv} candidateName={data.candidate.name} />
            </Panel>
          )}
          {!hr && <Panel title="Feedback">
            {fb ? (
              <div className="space-y-3 text-sm">
                <div className="flex items-center gap-2">
                  <StatusBadge value={fb.recommendation} />
                  <span className="font-mono text-2xl font-semibold">{fb.overall.toFixed(1)} / 5</span>
                  <span className="text-xs text-muted-foreground">by {fb.interviewer} · {fb.submittedAt}</span>
                </div>
                <ul className="grid grid-cols-2 gap-2 text-xs">
                  {fb.ratings.map((r) => (
                    <li key={r.skill} className="rounded bg-muted/50 p-2">
                      {r.skill}: <b>{r.score}/5</b>
                    </li>
                  ))}
                </ul>
                <p>
                  <b className="text-success">Strengths:</b> {fb.strengths}
                </p>
                <p>
                  <b className="text-destructive">Weaknesses:</b> {fb.weaknesses}
                </p>
                <p className="text-muted-foreground">{fb.notes}</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{data.scorecard.reason ?? "Waiting for the interviewer's feedback."}</p>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              Application: {data.application.stage} · {data.application.status}
            </p>
          </Panel>}
          <Panel title="History">
            <ol className="space-y-2 text-sm">
              {data.events.map((e, i) => (
                <li key={i} className="border-l-2 border-primary/30 pl-3">
                  <p className="font-medium">{e.action}</p>
                  <p className="text-xs text-muted-foreground">
                    {e.at} · {e.actor}
                    {e.from && e.to && e.from !== e.to && ` · ${e.from} → ${e.to}`}
                  </p>
                  {e.note && <p className="text-xs text-muted-foreground">{e.note}</p>}
                </li>
              ))}
            </ol>
          </Panel>
        </div>
        <div className="space-y-6">
          <Panel title="Details">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {(
                [
                  ["Interviewer", mine ? `${iv.interviewer} (You)` : iv.interviewer],
                  ["When", `${iv.date} ${iv.time} ${SCHEDULING_TZ_LABEL}`],
                  ["Duration", `${iv.duration} min`],
                  ["Status", listStatus],
                  ["Scheduled by", iv.scheduledBy ?? "—"],
                  ...(hr ? ([["Responsible HR", iv.responsibleUserId === viewer.id ? "You" : (iv.responsibleName ?? "—")]] as [string, string][]) : []),
                ] as [string, string][]
              ).map(([k, v]) => (
                <div key={k}>
                  <dt className="text-xs text-muted-foreground">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
              {iv.notes && (
                <div className="col-span-2">
                  <dt className="text-xs text-muted-foreground">Interview notes</dt>
                  <dd className="whitespace-pre-line">{iv.notes}</dd>
                </div>
              )}
            </dl>
          </Panel>
          <Panel title="Meeting">
            <div className="space-y-1 text-sm">
              <p>{iv.provider}</p>
              <p className="text-xs text-muted-foreground">{MEETING_STATUS[iv.meetingStatus ?? "none"] ?? iv.meetingStatus}</p>
              {iv.meetingLink && (
                <a href={iv.meetingLink} target="_blank" rel="noopener noreferrer" className="block break-all font-mono text-xs text-primary hover:underline">
                  {iv.meetingLink}
                </a>
              )}
            </div>
          </Panel>
          <Panel title="Emails">
            {data.emails.length === 0 ? (
              <p className="text-sm text-muted-foreground">None.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {data.emails.map((m, i) => (
                  <li key={i} className="rounded-lg border p-2.5">
                    <p className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{m.subject}</span>
                      <StatusBadge value={m.status} />
                    </p>
                    <p className="text-muted-foreground">
                      To {m.to} · {m.at}
                      {m.error && ` · ${m.error}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      <RescheduleDialog interview={resched} onOpenChange={(o) => (!o && setResched(null), !o && load())} />
      <CancelInterviewDialog interview={cancel} onOpenChange={(o) => (!o && setCancel(null), !o && load())} />
    </>
  );
}
