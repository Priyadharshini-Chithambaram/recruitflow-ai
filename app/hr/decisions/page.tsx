"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarPlus, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog, EmptyState, Field, Initials, PageHeader, Panel, StatusBadge } from "@/components/ui-kit";
import { ScheduleInterviewDialog } from "@/components/schedule-dialog";
import { applicationActions, sel, useDb } from "@/lib/mock/store";
import { DEMO_TODAY } from "@/lib/mock/logic";
import { cn } from "@/lib/utils";

const blank = { communication: 0, experience: 0, joiningAvailability: "", noticePeriod: "", currentCtc: "", expectedCtc: "", notes: "" };

function Rating({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <div>
      <p className="mb-1 text-sm font-medium">{label} *</p>
      <div className="flex gap-1" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => onChange(n)} className={cn("size-9 rounded-md border font-mono text-sm", n <= value ? "border-primary bg-ai text-primary-foreground" : "hover:border-primary/40")}>
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function DecisionsPage() {
  const db = useDb();
  // AppShell renders pages only after the client session check, so window is available here.
  const [appId, setAppId] = useState(() => (typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("app") ?? "")));
  const [f, setF] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [decision, setDecision] = useState<"Selected" | "Rejected" | null>(null);
  const [decisionNotes, setDecisionNotes] = useState("");
  const [schedule, setSchedule] = useState(false);

  const queue = db.applications.filter((a) => a.stage === "HR Round" || (a.stage === "Technical" && a.status === "On Hold"));
  const decided = db.applications.filter((a) => a.decision).sort((a, b) => (b.decision?.at ?? "").localeCompare(a.decision?.at ?? ""));

  useEffect(() => {
    if (!appId && queue[0]) setAppId(queue[0].id);
  }, [appId, queue]);

  const app = db.applications.find((a) => a.id === appId);
  useEffect(() => {
    setF(app?.hrEvaluation ? { ...app.hrEvaluation } : blank);
    setErrors({});
    setDecisionNotes("");
  }, [appId]); // eslint-disable-line react-hooks/exhaustive-deps

  const c = app ? sel.candidate(db, app.candidateId) : undefined;
  const ivs = app ? sel.interviewsFor(db, app.id) : [];
  const techFb = ivs.filter((i) => i.kind === "Technical").map((i) => sel.feedbackFor(db, i.id)).filter(Boolean);
  const hrIv = ivs.find((i) => i.kind === "HR" && i.status !== "Cancelled");
  const result = app ? sel.resultFor(db, app.id) : undefined;
  const hrDone = hrIv && (hrIv.status === "Completed" || (hrIv.startsAt ? Date.parse(hrIv.startsAt) <= Date.now() : hrIv.date <= DEMO_TODAY));
  const locked = !app || app.stage !== "HR Round" || Boolean(app.decision);

  const saveEval = async () => {
    if (!app) return;
    const e: Record<string, string> = {};
    if (!f.communication) e.communication = "Rate communication";
    if (!f.experience) e.experience = "Rate experience";
    if (!f.joiningAvailability.trim()) e.joiningAvailability = "Required";
    if (!f.noticePeriod.trim()) e.noticePeriod = "Required";
    if (!f.expectedCtc.trim()) e.expectedCtc = "Required";
    if (f.notes.trim().length < 10) e.notes = "At least 10 characters";
    setErrors(e);
    if (Object.keys(e).length) return toast.error("Complete the required fields");
    const r = await applicationActions.submitHrEvaluation(app.id, { ...f, interviewId: hrIv?.id, joiningAvailability: f.joiningAvailability.trim(), noticePeriod: f.noticePeriod.trim(), currentCtc: f.currentCtc.trim(), expectedCtc: f.expectedCtc.trim(), notes: f.notes.trim() });
    if (!r.ok) return toast.error(r.error);
    toast.success("HR interview evaluation saved");
  };

  return (
    <>
      <PageHeader title="HR interview & final decision" description="Record the HR interview (communication, experience, joining availability, compensation), then mark the candidate Selected (→ Offer) or Rejected." />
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
                    <span className="text-[10px] text-muted-foreground">{a.stage === "Technical" ? "On hold" : a.hrEvaluation ? "Evaluated" : "HR round"}</span>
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
                  hrIv ? (
                    <span className="text-xs text-muted-foreground">
                      {hrIv.date} {hrIv.time} · {hrIv.provider} · <StatusBadge value={hrIv.status} />
                    </span>
                  ) : !app.decision ? (
                    <Button size="sm" variant="outline" onClick={() => setSchedule(true)}>
                      <CalendarPlus className="size-4" /> Schedule HR interview
                    </Button>
                  ) : undefined
                }
              >
                {hrIv && !hrDone && !app.hrEvaluation && <p className="mb-3 text-xs text-muted-foreground">The HR interview is scheduled for {hrIv.date}. You can still record the evaluation now if it took place early.</p>}
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <Rating label="Communication" value={f.communication} onChange={(n) => !locked && setF({ ...f, communication: n })} />
                    {errors.communication && <p className="mt-1 text-xs text-destructive">{errors.communication}</p>}
                  </div>
                  <div>
                    <Rating label="Relevant experience" value={f.experience} onChange={(n) => !locked && setF({ ...f, experience: n })} />
                    {errors.experience && <p className="mt-1 text-xs text-destructive">{errors.experience}</p>}
                  </div>
                  <Field label="Joining availability *" error={errors.joiningAvailability}>
                    <Input disabled={locked} value={f.joiningAvailability} onChange={(e) => setF({ ...f, joiningAvailability: e.target.value })} placeholder="e.g. 2026-12-15" />
                  </Field>
                  <Field label="Notice period *" error={errors.noticePeriod}>
                    <Input disabled={locked} value={f.noticePeriod} onChange={(e) => setF({ ...f, noticePeriod: e.target.value })} placeholder="e.g. 30 days" />
                  </Field>
                  <Field label="Current CTC">
                    <Input disabled={locked} value={f.currentCtc} onChange={(e) => setF({ ...f, currentCtc: e.target.value })} placeholder="₹14 LPA" />
                  </Field>
                  <Field label="Expected CTC *" error={errors.expectedCtc}>
                    <Input disabled={locked} value={f.expectedCtc} onChange={(e) => setF({ ...f, expectedCtc: e.target.value })} placeholder="₹18 LPA" />
                  </Field>
                  <Field label="Notes *" error={errors.notes} className="sm:col-span-2">
                    <Textarea disabled={locked} rows={3} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
                  </Field>
                </div>
                {!locked && (
                  <div className="mt-4 flex justify-end">
                    <Button onClick={saveEval}>{app.hrEvaluation ? "Update evaluation" : "Save evaluation"}</Button>
                  </div>
                )}
              </Panel>
            )}

            <Panel title="Final decision">
              {app.decision ? (
                <p className="text-sm">
                  <StatusBadge value={app.decision.outcome} /> {app.decision.notes} <span className="text-xs text-muted-foreground">· {app.decision.at}</span>
                </p>
              ) : (
                <>
                  <Textarea rows={2} value={decisionNotes} onChange={(e) => setDecisionNotes(e.target.value)} placeholder="Decision notes (required)" />
                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <Button variant="outline" disabled={decisionNotes.trim().length < 5} onClick={() => setDecision("Rejected")}>
                      <X className="size-4" /> Reject
                    </Button>
                    <Button
                      disabled={decisionNotes.trim().length < 5 || app.stage !== "HR Round" || !app.hrEvaluation}
                      title={app.stage !== "HR Round" ? "Only HR Round candidates can be selected" : !app.hrEvaluation ? "Save the HR interview evaluation first" : undefined}
                      onClick={() => setDecision("Selected")}
                    >
                      <Check className="size-4" /> Select → Offer
                    </Button>
                  </div>
                  {app.stage === "HR Round" && !app.hrEvaluation && <p className="mt-2 text-right text-xs text-muted-foreground">Selecting requires a saved HR interview evaluation.</p>}
                </>
              )}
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
      <ConfirmDialog
        open={!!decision}
        onOpenChange={(o) => !o && setDecision(null)}
        title={decision === "Selected" ? `Select ${c?.name}?` : `Reject ${c?.name}?`}
        description={decision === "Selected" ? "The candidate moves to the Offer stage. You can then draft an offer." : "The candidate is marked Rejected. The interviewers involved are notified."}
        confirmLabel={decision === "Selected" ? "Select" : "Reject"}
        destructive={decision === "Rejected"}
        onConfirm={() => {
          if (app && decision) {
            applicationActions.finalDecision(app.id, decision, decisionNotes.trim());
            toast.success(decision === "Selected" ? "Selected — moved to Offer" : "Candidate rejected");
          }
          setDecision(null);
        }}
      />
    </>
  );
}
