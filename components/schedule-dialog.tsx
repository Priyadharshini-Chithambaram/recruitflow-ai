"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, CheckCircle2, Link2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FilterSelect, Initials, SimBadge } from "@/components/ui-kit";
import { actorName, interviewActions, sel, useDb } from "@/lib/mock/store";
import { DEMO_TODAY, addDaysISO, dayKey, findConflict, mockMeetingLink, recommendInterviewers, toMinutes } from "@/lib/mock/logic";
import type { Interview, MeetingProvider } from "@/lib/mock/types";
import { cn } from "@/lib/utils";

const TIMES = Array.from({ length: 18 }, (_, i) => `${String(9 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}`);
const PROVIDERS: MeetingProvider[] = ["Google Meet", "Zoom", "Microsoft Teams", "Onsite"];
const nextWeekday = (iso: string) => {
  let d = addDaysISO(iso, 1);
  while (["Sat", "Sun"].includes(dayKey(d))) d = addDaysISO(d, 1);
  return d;
};

export function ScheduleInterviewDialog({
  open,
  onOpenChange,
  kind,
  applicationId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  kind: "Technical" | "HR";
  applicationId?: string;
}) {
  const db = useDb();
  const eligible = useMemo(
    () =>
      db.applications.filter(
        (a) =>
          (kind === "Technical" ? a.stage === "Technical" : a.stage === "HR Round") &&
          !db.interviews.some((i) => i.applicationId === a.id && i.kind === kind && i.status === "Scheduled")
      ),
    [db, kind]
  );
  const [appId, setAppId] = useState("");
  const [date, setDate] = useState(nextWeekday(DEMO_TODAY));
  const [time, setTime] = useState("10:00");
  const [duration, setDuration] = useState(kind === "HR" ? "45" : "60");
  const [provider, setProvider] = useState<MeetingProvider>("Google Meet");
  const [round, setRound] = useState(kind === "HR" ? "HR Interview" : "Technical Interview");
  const [override, setOverride] = useState(false);
  const [manualId, setManualId] = useState("");

  useEffect(() => {
    if (!open) return;
    setAppId(applicationId ?? eligible[0]?.id ?? "");
    setDate(nextWeekday(DEMO_TODAY));
    setTime("10:00");
    setDuration(kind === "HR" ? "45" : "60");
    setRound(kind === "HR" ? "HR Interview" : "Technical Interview");
    setOverride(false);
    setManualId("");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const app = db.applications.find((a) => a.id === appId);
  const job = app ? sel.job(db, app.jobId) : undefined;
  const dur = Number(duration);
  const recs = useMemo(() => (job && kind === "Technical" ? recommendInterviewers(job, db.interviewers, db.interviews, { date, time, duration: dur }) : []), [job, kind, db, date, time, dur]);
  const top = recs.find((r) => !r.conflict);
  const interviewerId = kind === "HR" ? "HR-1" : override && manualId ? manualId : (top?.interviewer.id ?? "");
  const chosen = recs.find((r) => r.interviewer.id === interviewerId);
  const conflict = interviewerId ? findConflict(db.interviews, interviewerId, date, time, dur) : null;
  const dayInterviews = db.interviews.filter((i) => i.interviewerId === interviewerId && i.date === date && i.status === "Scheduled").sort((a, b) => a.time.localeCompare(b.time));
  const ivProfile = db.interviewers.find((x) => x.id === interviewerId);
  const daySlots = ivProfile ? ivProfile.availability.filter((s) => s.startsWith(dayKey(date))).map((s) => s.slice(4)) : [];
  const weekend = ["Sat", "Sun"].includes(dayKey(date));
  const previewLink = mockMeetingLink(provider, `preview-${appId}-${date}-${time}`);
  const c = app ? sel.candidate(db, app.candidateId) : undefined;

  const confirm = () => {
    if (!app) return toast.error("Select a candidate");
    if (!interviewerId) return toast.error("No interviewer available for this slot — pick another time.");
    if (date < DEMO_TODAY) return toast.error("Date cannot be in the past");
    const r = interviewActions.schedule({ applicationId: app.id, kind, interviewerId, round: round.trim() || `${kind} Interview`, date, time, duration: dur, provider, recommendationScore: chosen?.score });
    if (!r.ok) return toast.error(r.error);
    toast.success(`${round} scheduled with ${r.interview?.interviewer} · invite simulated (no email/calendar event created)`);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Schedule {kind === "HR" ? "HR" : "technical"} interview</DialogTitle>
          <DialogDescription>
            {kind === "Technical" ? "The best-matching available interviewer is recommended automatically from skills, domain, experience and availability." : "HR interviews are conducted by the HR team."}
          </DialogDescription>
        </DialogHeader>

        {eligible.length === 0 && !applicationId ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No candidates are waiting for a{kind === "HR" ? "n HR" : " technical"} interview. Candidates appear here after {kind === "HR" ? "a positive technical interview" : "passing the assessment"}.
          </p>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
            <div className="space-y-4">
              <Field label="Candidate">
                <FilterSelect
                  value={appId}
                  onChange={setAppId}
                  options={(applicationId ? db.applications.filter((a) => a.id === applicationId) : eligible).map((a) => ({ value: a.id, label: `${sel.candidateName(db, a.candidateId)} · ${sel.jobTitle(db, a.jobId)}` }))}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Date">
                  <Input type="date" min={DEMO_TODAY} value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
                <Field label="Time">
                  <FilterSelect value={time} onChange={setTime} options={TIMES.map((t) => ({ value: t, label: t }))} />
                </Field>
                <Field label="Duration">
                  <FilterSelect value={duration} onChange={setDuration} options={["30", "45", "60", "90"].map((v) => ({ value: v, label: `${v} min` }))} />
                </Field>
              </div>
              {weekend && <p className="text-xs text-warning-foreground">Selected date is a weekend.</p>}

              {kind === "Technical" && (
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <p className="flex items-center gap-1.5 text-sm font-medium">
                      <Sparkles className="size-4 text-primary" /> Interviewer recommendation <SimBadge />
                    </p>
                    <label className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Switch checked={override} onCheckedChange={(v) => (setOverride(v), setManualId(top?.interviewer.id ?? ""))} /> Override
                    </label>
                  </div>
                  <ul className="space-y-2">
                    {recs.map((r, idx) => {
                      const isChosen = r.interviewer.id === interviewerId;
                      const selectable = override && !r.conflict;
                      return (
                        <li key={r.interviewer.id}>
                          <button
                            type="button"
                            disabled={!selectable}
                            onClick={() => setManualId(r.interviewer.id)}
                            className={cn("flex w-full items-start gap-3 rounded-lg border p-3 text-left transition", isChosen && "border-primary bg-accent/50", selectable && "hover:border-primary/40", !selectable && !isChosen && "opacity-70")}
                          >
                            <Initials name={r.interviewer.name} />
                            <div className="min-w-0 flex-1">
                              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                                {r.interviewer.name}
                                {r === top && <span className="rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success">Recommended</span>}
                                {r.conflict && <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[10px] font-semibold text-destructive">Conflict</span>}
                                {idx > 0 && !r.conflict && r !== top && <span className="text-[10px] text-muted-foreground">#{idx + 1}</span>}
                              </p>
                              <p className="text-xs text-muted-foreground">{r.interviewer.title}</p>
                              <p className="mt-1 text-[11px] text-muted-foreground">{r.reasons.join(" · ")}</p>
                            </div>
                            <span className="font-mono text-lg font-semibold">{r.score}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Round name">
                  <Input value={round} onChange={(e) => setRound(e.target.value)} />
                </Field>
                <Field label="Meeting provider">
                  <FilterSelect value={provider} onChange={(v) => setProvider(v as MeetingProvider)} options={PROVIDERS.map((p) => ({ value: p, label: p === "Onsite" ? "Onsite (office)" : p }))} />
                </Field>
              </div>
            </div>

            <aside className="space-y-4">
              <div className="rounded-xl border p-4">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <CalendarClock className="size-3.5" /> Availability · {dayKey(date)} {date.slice(5)}
                </p>
                <p className="text-sm font-medium">{kind === "HR" ? `${actorName()} (HR)` : (ivProfile?.name ?? "—")}</p>
                {kind === "Technical" && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {daySlots.length ? (
                      daySlots.map((s) => (
                        <button key={s} type="button" onClick={() => setTime(s)} className={cn("rounded-md border px-2 py-0.5 font-mono text-[11px]", s === time ? "border-primary bg-ai text-primary-foreground" : "hover:border-primary/40")}>
                          {s}
                        </button>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">No published slots this day.</span>
                    )}
                  </div>
                )}
                <p className="mt-3 text-[11px] font-medium text-muted-foreground">Booked</p>
                <ul className="mt-1 space-y-1 text-xs">
                  {dayInterviews.length ? (
                    dayInterviews.map((i) => (
                      <li key={i.id} className={cn("rounded border px-2 py-1", toMinutes(i.time) < toMinutes(time) + dur && toMinutes(i.time) + i.duration > toMinutes(time) && "border-destructive/40 bg-destructive/5")}>
                        <span className="font-mono">{i.time}</span> · {sel.candidateName(db, i.candidateId)} ({i.duration}m)
                      </li>
                    ))
                  ) : (
                    <li className="text-muted-foreground">Nothing booked.</li>
                  )}
                </ul>
                {conflict ? (
                  <p className="mt-3 flex items-start gap-1.5 text-xs text-destructive">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Conflicts with {sel.candidateName(db, conflict.candidateId)} at {conflict.time}.
                  </p>
                ) : interviewerId ? (
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-success">
                    <CheckCircle2 className="size-3.5" /> Slot is free
                  </p>
                ) : null}
              </div>

              <div className="rounded-xl border bg-muted/30 p-4 text-sm">
                <p className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Meeting preview <SimBadge label="Mock" />
                </p>
                <p className="font-medium">{round || `${kind} Interview`}</p>
                <p className="text-xs text-muted-foreground">
                  {c?.name} · {job?.title}
                </p>
                <p className="mt-2 text-xs">
                  {date} · {time} · {duration} min
                </p>
                <p className="text-xs">With {kind === "HR" ? actorName() : (ivProfile?.name ?? "—")}</p>
                {provider === "Onsite" ? (
                  <p className="mt-2 text-xs text-muted-foreground">Onsite · TalentFlow office</p>
                ) : (
                  <p className="mt-2 flex items-center gap-1 break-all font-mono text-[11px] text-muted-foreground">
                    <Link2 className="size-3 shrink-0" /> {previewLink}
                  </p>
                )}
                <p className="mt-2 text-[10px] text-muted-foreground">Mock link only — no {provider} meeting or calendar invite is created.</p>
              </div>
            </aside>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={!app || !interviewerId || Boolean(conflict)}>
            Confirm schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RescheduleDialog({ interview, onOpenChange }: { interview: Interview | null; onOpenChange: (o: boolean) => void }) {
  const db = useDb();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  useEffect(() => {
    if (interview) {
      setDate(interview.date < DEMO_TODAY ? nextWeekday(DEMO_TODAY) : interview.date);
      setTime(interview.time.length === 5 && TIMES.includes(interview.time) ? interview.time : "10:00");
    }
  }, [interview]);
  if (!interview) return null;
  const conflict = findConflict(db.interviews, interview.interviewerId, date, time, interview.duration, interview.id);
  return (
    <Dialog open={!!interview} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reschedule interview</DialogTitle>
          <DialogDescription>
            {sel.candidateName(db, interview.candidateId)} · {interview.round} with {interview.interviewer} (currently {interview.date} {interview.time})
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Field label="New date">
            <Input type="date" min={DEMO_TODAY} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="New time">
            <FilterSelect value={time} onChange={setTime} options={TIMES.map((t) => ({ value: t, label: t }))} />
          </Field>
        </div>
        {conflict && (
          <p className="flex items-center gap-1.5 text-xs text-destructive">
            <AlertTriangle className="size-3.5" /> {interview.interviewer} is busy with {sel.candidateName(db, conflict.candidateId)} at {conflict.time}.
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={Boolean(conflict) || !date}
            onClick={() => {
              const r = interviewActions.reschedule(interview.id, date, time);
              if (!r.ok) return toast.error(r.error);
              toast.success("Interview rescheduled · participants notified (simulated)");
              onOpenChange(false);
            }}
          >
            Reschedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CancelInterviewDialog({ interview, onOpenChange }: { interview: Interview | null; onOpenChange: (o: boolean) => void }) {
  const db = useDb();
  const [reason, setReason] = useState("");
  useEffect(() => setReason(""), [interview]);
  if (!interview) return null;
  return (
    <Dialog open={!!interview} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel interview?</DialogTitle>
          <DialogDescription>
            {sel.candidateName(db, interview.candidateId)} · {interview.round} on {interview.date} at {interview.time} with {interview.interviewer}.
          </DialogDescription>
        </DialogHeader>
        <Field label="Reason (required)">
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Candidate requested a different week" />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Keep interview
          </Button>
          <Button
            variant="destructive"
            disabled={reason.trim().length < 5}
            onClick={() => {
              interviewActions.cancel(interview.id, reason.trim());
              toast("Interview cancelled · participants notified (simulated)");
              onOpenChange(false);
            }}
          >
            Cancel interview
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
