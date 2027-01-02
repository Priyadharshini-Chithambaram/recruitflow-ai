"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { CalendarClock, CalendarPlus, Check, ClipboardEdit, Gavel, Loader2, PauseCircle, UserRoundCog, Video, X, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmDialog, Field, StatusBadge } from "@/components/ui-kit";
import { useViewer } from "@/components/session";
import { api } from "@/lib/api-client";
import { canDecide, decisionBlock, hrFeedbackBlock, hrRoundState, listStatusOf } from "@/lib/hr-round";
import { hrRoundActions } from "@/lib/mock/store";
import type { Application, HrEvaluation, Interview } from "@/lib/mock/types";
import { hrFeedbackSchema, type FinalDecisionOutcome } from "@/lib/validation/interview";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/* HR interviewers (other HR users)                                     */
/* ------------------------------------------------------------------ */
export type HrHost = { id: string; name: string; title: string; email: string; role: string; upcoming: number };

/** Active HR users who can host an HR interview (the signed-in user is excluded by the server). */
export function useHrHosts(enabled: boolean) {
  const [hosts, setHosts] = useState<HrHost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!enabled || hosts) return;
    api<HrHost[]>("/api/interviews/hr-hosts")
      .then((h) => (setHosts(h), setError(null)))
      .catch((e) => (setHosts([]), setError(e instanceof Error ? e.message : "Couldn't load HR users.")));
  }, [enabled, hosts]);
  return { hosts, error };
}

/**
 * HR feedback for the interviewer portal (an interviewer in the Human Resources department hosting an
 * HR interview). The browser copy of the application has no HR evaluation for interviewers, so the
 * submitted evaluation is read from the interview endpoint, which returns it to the host only.
 */
export function HostedHrFeedback({ interview, stage }: { interview: Interview; stage: Application["stage"] }) {
  const [evaluation, setEvaluation] = useState<HrEvaluation | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const done = interview.status === "Completed" || interview.feedback === "Submitted";
  useEffect(() => {
    if (!done) return void setEvaluation(null);
    let live = true;
    api<{ application: { hrEvaluation?: HrEvaluation | null } }>(`/api/interviews/${interview.id}`)
      .then((r) => live && (setEvaluation(r.application.hrEvaluation ?? null), setError(null)))
      .catch((e) => live && setError(e instanceof Error ? e.message : "Couldn't load the feedback."));
    return () => {
      live = false;
    };
  }, [interview.id, done]);
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (evaluation === undefined) return <Loader2 className="size-4 animate-spin text-muted-foreground" />;
  if (done && !evaluation) return <p className="text-sm text-muted-foreground">HR feedback for this interview has been submitted.</p>;
  return <HrFeedbackForm interview={interview} application={{ stage, hrEvaluation: evaluation ?? undefined }} />;
}

/* ------------------------------------------------------------------ */
/* HR feedback form (same fields and rules as before)                   */
/* ------------------------------------------------------------------ */
const blank = { communication: 0, experience: 0, joiningAvailability: "", noticePeriod: "", currentCtc: "", expectedCtc: "", notes: "" };

function Rating({ value, onChange, label, disabled }: { value: number; onChange: (n: number) => void; label: string; disabled?: boolean }) {
  return (
    <div>
      <p className="mb-1 text-sm font-medium">{label} *</p>
      <div className="flex gap-1" role="radiogroup" aria-label={label}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            disabled={disabled}
            onClick={() => onChange(n)}
            className={cn("size-9 rounded-md border font-mono text-sm disabled:cursor-not-allowed", n <= value ? "border-primary bg-ai text-primary-foreground" : "hover:border-primary/40")}
          >
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Read-only view of a submitted HR evaluation. */
export function HrFeedbackView({ evaluation }: { evaluation: HrEvaluation }) {
  return (
    <dl className="grid gap-3 text-sm sm:grid-cols-3">
      {(
        [
          ["Communication", `${evaluation.communication}/5`],
          ["Relevant experience", `${evaluation.experience}/5`],
          ["Joining availability", evaluation.joiningAvailability],
          ["Notice period", evaluation.noticePeriod],
          ["Current CTC", evaluation.currentCtc || "—"],
          ["Expected CTC", evaluation.expectedCtc],
        ] as const
      ).map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-muted-foreground">{k}</dt>
          <dd className="font-medium">{v}</dd>
        </div>
      ))}
      <div className="sm:col-span-3">
        <dt className="text-xs text-muted-foreground">Notes</dt>
        <dd className="whitespace-pre-line">{evaluation.notes}</dd>
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-3">
        Submitted by {evaluation.by} · {evaluation.submittedAt}
      </p>
    </dl>
  );
}

/**
 * HR interview feedback: editable only for the HR interviewer assigned to the interview once it has
 * started; everyone else sees why not. Submitting completes the interview and notifies the responsible HR.
 */
export function HrFeedbackForm({ interview, application, onSubmitted }: { interview: Interview; application: Pick<Application, "stage" | "hrEvaluation">; onSubmitted?: () => void }) {
  const viewer = useViewer();
  const [f, setF] = useState(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [, tick] = useState(0);
  // the form opens at the start time without a reload
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => (setF(blank), setErrors({})), [interview.id]);

  if (application.hrEvaluation) return <HrFeedbackView evaluation={application.hrEvaluation} />;
  const block = hrFeedbackBlock(interview, viewer, application);
  const locked = !!block;

  const submit = async () => {
    const parsed = hrFeedbackSchema.safeParse(f);
    if (!parsed.success) {
      const e: Record<string, string> = {};
      for (const i of parsed.error.issues) e[String(i.path[0])] ??= i.message;
      setErrors(e);
      return toast.error("Complete the required fields");
    }
    setErrors({});
    setSaving(true);
    const r = await hrRoundActions.submitFeedback(interview.id, parsed.data);
    setSaving(false);
    if (!r.ok) return toast.error(r.error);
    const n = r.value.notified;
    toast.success(`HR feedback submitted.${n.sent ? ` ${interview.responsibleName ?? "The responsible HR"} was notified to make the final decision.` : "skipped" in n ? " You can now make the final decision." : " The responsible HR couldn't be emailed."}`);
    onSubmitted?.();
  };

  return (
    <div>
      {block && <p className="mb-3 rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">{block}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Rating label="Communication" value={f.communication} disabled={locked} onChange={(n) => setF({ ...f, communication: n })} />
          {errors.communication && <p className="mt-1 text-xs text-destructive">{errors.communication}</p>}
        </div>
        <div>
          <Rating label="Relevant experience" value={f.experience} disabled={locked} onChange={(n) => setF({ ...f, experience: n })} />
          {errors.experience && <p className="mt-1 text-xs text-destructive">{errors.experience}</p>}
        </div>
        <Field label="Joining availability *" error={errors.joiningAvailability}>
          <Input disabled={locked} value={f.joiningAvailability} maxLength={120} onChange={(e) => setF({ ...f, joiningAvailability: e.target.value })} placeholder="e.g. 2027-02-15" />
        </Field>
        <Field label="Notice period *" error={errors.noticePeriod}>
          <Input disabled={locked} value={f.noticePeriod} maxLength={120} onChange={(e) => setF({ ...f, noticePeriod: e.target.value })} placeholder="e.g. 30 days" />
        </Field>
        <Field label="Current CTC">
          <Input disabled={locked} value={f.currentCtc} maxLength={120} onChange={(e) => setF({ ...f, currentCtc: e.target.value })} placeholder="₹14 LPA" />
        </Field>
        <Field label="Expected CTC *" error={errors.expectedCtc}>
          <Input disabled={locked} value={f.expectedCtc} maxLength={120} onChange={(e) => setF({ ...f, expectedCtc: e.target.value })} placeholder="₹18 LPA" />
        </Field>
        <Field label="Notes *" error={errors.notes} className="sm:col-span-2">
          <Textarea disabled={locked} rows={3} maxLength={5000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
      {!locked && (
        <div className="mt-4 flex items-center justify-end gap-3">
          <span className="text-xs text-muted-foreground">Feedback is submitted once and can&apos;t be edited.</span>
          <Button onClick={submit} disabled={saving}>
            {saving && <Loader2 className="size-4 animate-spin" />} Submit HR feedback
          </Button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Final decision                                                       */
/* ------------------------------------------------------------------ */
const OUTCOME_COPY: Record<FinalDecisionOutcome, { title: string; body: string; toast: string }> = {
  Selected: { title: "Select", body: "The candidate moves to Offer & Hired, where you can draft the offer.", toast: "Selected: moved to Offer & Hired" },
  Rejected: { title: "Reject", body: "The candidate is marked Rejected with your notes as the reason.", toast: "Candidate rejected" },
  "On Hold": { title: "Put on hold", body: "The candidate stays in the HR Round; you can review the decision later.", toast: "Candidate put on hold" },
};

/**
 * Final hiring decision after the HR feedback: Selected / Rejected / On Hold, by the responsible HR or an
 * admin (the server enforces this; the UI only explains it). Candidates on hold can be decided again.
 */
export function DecisionPanel({ app, hrInterview, candidateName, technicalHold }: { app: Application; hrInterview?: Interview; candidateName: string; technicalHold?: boolean }) {
  const viewer = useViewer();
  const [notes, setNotes] = useState("");
  const [confirm, setConfirm] = useState<FinalDecisionOutcome | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => setNotes(""), [app.id]);
  const d = app.decision;
  const history = d ? [...(d.history ?? []), { outcome: d.outcome, notes: d.notes, at: d.at, by: d.by }] : [];
  const final = d && d.outcome !== "On Hold" && app.stage !== "HR Round";

  const block = technicalHold ? null : decisionBlock(app, hrInterview);
  const allowed = technicalHold || canDecide(viewer, hrInterview);
  const options: FinalDecisionOutcome[] = technicalHold ? ["Rejected"] : ["Rejected", "On Hold", "Selected"];

  const run = async () => {
    if (!confirm) return;
    setSaving(true);
    const r = await hrRoundActions.decide(app.id, { outcome: confirm, notes: notes.trim() });
    setSaving(false);
    setConfirm(null);
    if (!r.ok) return toast.error(r.error);
    toast.success(OUTCOME_COPY[confirm].toast);
    setNotes("");
  };

  return (
    <div className="space-y-3">
      {history.length > 0 && (
        <ul className="space-y-2 text-sm">
          {history.map((h, i) => (
            <li key={`${h.at}-${i}`} className={cn("rounded-lg border p-3", i < history.length - 1 && "opacity-70")}>
              <p className="flex flex-wrap items-center gap-2">
                <StatusBadge value={h.outcome} />
                <span className="text-xs text-muted-foreground">
                  by {h.by} · {h.at}
                  {i < history.length - 1 && " · earlier decision"}
                </span>
              </p>
              <p className="mt-1 whitespace-pre-line">{h.notes || "No notes."}</p>
            </li>
          ))}
        </ul>
      )}
      {final ? null : block ? (
        <p className="text-sm text-muted-foreground">{block}</p>
      ) : !allowed ? (
        <p className="text-sm text-muted-foreground">Only {hrInterview?.responsibleName ?? "the responsible HR"} (responsible for this HR interview) or an admin can make the final decision.</p>
      ) : (
        <>
          {d?.outcome === "On Hold" && <p className="text-xs text-muted-foreground">{candidateName} is on hold. Review the feedback and record a new decision.</p>}
          <Field label={`Decision notes (required${options.includes("Rejected") ? "; used as the rejection reason" : ""})`}>
            <Textarea rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Why this decision?" />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            {options.map((o) => (
              <Button key={o} variant={o === "Selected" ? "default" : "outline"} disabled={notes.trim().length < 5 || saving} onClick={() => setConfirm(o)}>
                {o === "Selected" ? <Check className="size-4" /> : o === "Rejected" ? <X className="size-4" /> : <PauseCircle className="size-4" />}
                {o === "Selected" ? "Select → Offer & Hired" : o === "Rejected" ? "Reject" : "Put on hold"}
              </Button>
            ))}
          </div>
        </>
      )}
      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm ? `${OUTCOME_COPY[confirm].title} ${candidateName}?` : ""}
        description={confirm ? OUTCOME_COPY[confirm].body : ""}
        confirmLabel={confirm ? OUTCOME_COPY[confirm].title : "Confirm"}
        destructive={confirm === "Rejected"}
        onConfirm={run}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Candidate details: the HR-interview step and its actions             */
/* ------------------------------------------------------------------ */
/**
 * What the HR interview step shows for the signed-in user: schedule → scheduled (view, join, reschedule,
 * reassign, cancel) → feedback (submit / awaiting) → decision → selected / on hold / rejected.
 */
export function HrInterviewStep({
  app,
  interviews,
  onSchedule,
  onReschedule,
  onCancel,
}: {
  app: Application;
  interviews: Interview[];
  onSchedule: () => void;
  onReschedule: (iv: Interview) => void;
  onCancel: (iv: Interview) => void;
}) {
  const viewer = useViewer();
  const { state, interview } = hrRoundState(app, interviews, viewer);
  const iv = interview ? interviews.find((i) => i.id === interview.id) : undefined;
  const who = (i?: Interview) => (i ? (i.hostUserId === viewer.id ? "You" : i.interviewer) : "—");
  const responsible = !!iv && (viewer.role === "admin" || iv.responsibleUserId === viewer.id);
  const canManage = !!iv && (responsible || iv.hostUserId === viewer.id);
  const decide = canDecide(viewer, iv);

  const box = (tone: string, title: string, body: React.ReactNode, actions?: React.ReactNode) => (
    <div className={cn("rounded-xl border p-4", tone)}>
      <p className="text-sm font-semibold">{title}</p>
      <div className="mt-1 text-sm text-muted-foreground">{body}</div>
      {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
  const details = iv && (
    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
      {(
        [
          ["Interviewer", who(iv)],
          ["When", `${iv.date} ${iv.time} IST`],
          ["Duration", `${iv.duration} min`],
          ["Provider", iv.provider],
          ["Scheduled by", iv.scheduledBy ?? "—"],
          ["Responsible HR", iv.responsibleUserId === viewer.id ? "You" : (iv.responsibleName ?? "—")],
          ["Status", listStatusOf(iv)],
        ] as const
      ).map(([k, v]) => (
        <div key={k}>
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="font-medium text-foreground">{v}</dd>
        </div>
      ))}
      {iv.meetingLink && iv.status === "Scheduled" && (
        <div className="col-span-2 sm:col-span-4">
          <dt className="text-muted-foreground">Meeting link</dt>
          <dd className="break-all font-mono">
            <a href={iv.meetingLink} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
              {iv.meetingLink}
            </a>
          </dd>
        </div>
      )}
    </dl>
  );
  const view = iv && (
    <Button size="sm" variant="outline" asChild>
      <Link href={`/hr/interviews/${iv.id}`}>View details</Link>
    </Button>
  );

  switch (state) {
    case "schedule":
      return box("border-info/30 bg-info/5", "Technical interview passed: schedule the HR interview", "Host it yourself, or assign another HR. The assigned HR submits the feedback; you make the final decision.", (
        <Button size="sm" onClick={onSchedule}>
          <CalendarPlus className="size-4" /> Schedule HR interview
        </Button>
      ));
    case "schedule_again":
      return box("border-warning/30 bg-warning/5", "HR interview cancelled", <>{iv?.cancelReason ? `Reason: ${iv.cancelReason}` : "The last HR interview was cancelled."} Schedule a new one to continue.</>, (
        <>
          <Button size="sm" onClick={onSchedule}>
            <CalendarPlus className="size-4" /> Schedule HR interview again
          </Button>
          {view}
        </>
      ));
    case "scheduled":
      return box("border-info/30 bg-info/5", `HR interview scheduled${iv?.hostUserId === viewer.id ? " with you" : ` with ${iv?.interviewer}`}`, details, (
        <>
          {view}
          {iv?.meetingLink && (
            <Button size="sm" variant="outline" asChild>
              <a href={iv.meetingLink} target="_blank" rel="noopener noreferrer">
                <Video className="size-4" /> Join
              </a>
            </Button>
          )}
          {canManage && iv && (
            <Button size="sm" variant="outline" onClick={() => onReschedule(iv)}>
              <CalendarClock className="size-4" /> Reschedule
            </Button>
          )}
          {responsible && iv && (
            <Button size="sm" variant="outline" onClick={() => onReschedule(iv)}>
              <UserRoundCog className="size-4" /> Reassign
            </Button>
          )}
          {canManage && iv && (
            <Button size="sm" variant="outline" className="text-destructive" onClick={() => onCancel(iv)}>
              <XCircle className="size-4" /> Cancel
            </Button>
          )}
        </>
      ));
    case "feedback_mine":
      return box("border-warning/30 bg-warning/5", "HR interview done: submit your HR feedback", details, (
        <>
          <Button size="sm" asChild>
            <Link href={`/hr/interviews/${iv!.id}`}>
              <ClipboardEdit className="size-4" /> Submit HR feedback
            </Link>
          </Button>
          {canManage && (
            <Button size="sm" variant="outline" className="text-destructive" onClick={() => onCancel(iv!)}>
              <XCircle className="size-4" /> Cancel
            </Button>
          )}
        </>
      ));
    case "feedback_other":
      return box("border-warning/30 bg-warning/5", `Awaiting HR feedback from ${iv?.interviewer}`, details, (
        <>
          <StatusBadge value="Awaiting Feedback" />
          {view}
          {canManage && (
            <Button size="sm" variant="outline" className="text-destructive" onClick={() => onCancel(iv!)}>
              <XCircle className="size-4" /> Cancel
            </Button>
          )}
        </>
      ));
    case "decision_pending":
      return box("border-info/30 bg-info/5", decide ? "HR feedback submitted: make the hiring decision" : "HR feedback submitted: final decision pending", app.hrEvaluation ? `Communication ${app.hrEvaluation.communication}/5 · Experience ${app.hrEvaluation.experience}/5 · Expected ${app.hrEvaluation.expectedCtc} · by ${app.hrEvaluation.by}` : "", (
        <>
          <Button size="sm" variant="outline" asChild>
            <Link href={iv ? `/hr/interviews/${iv.id}` : `/hr/decisions?app=${app.id}`}>View HR feedback</Link>
          </Button>
          {decide ? (
            <Button size="sm" asChild>
              <Link href={`/hr/decisions?app=${app.id}`}>
                <Gavel className="size-4" /> Make hiring decision
              </Link>
            </Button>
          ) : (
            <span className="self-center text-xs text-muted-foreground">Decision by {iv?.responsibleName ?? "the responsible HR"}</span>
          )}
        </>
      ));
    case "on_hold":
      return box("border-warning/30 bg-warning/5", "On hold after the HR interview", app.decision ? `${app.decision.notes} · by ${app.decision.by} · ${app.decision.at}` : "", (
        <Button size="sm" asChild>
          <Link href={`/hr/decisions?app=${app.id}`}>
            <Gavel className="size-4" /> Review decision
          </Link>
        </Button>
      ));
    default:
      return null;
  }
}
