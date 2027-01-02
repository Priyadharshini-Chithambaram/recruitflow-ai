"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, Check, CheckCircle2, ChevronsUpDown, ExternalLink, Link2, Loader2, RefreshCw, Settings2, Sparkles, UserRound, Users, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useHrHosts } from "@/components/hr-interview";
import { useViewer } from "@/components/session";
import { Field, FilterSelect, Initials } from "@/components/ui-kit";
import { api, errorMessage } from "@/lib/api-client";
import { actorName, emailSummary, interviewActions, sel, useDb } from "@/lib/mock/store";
import type { Interview } from "@/lib/mock/types";
import { addDays, fromMin, isWorkingDay, SCHEDULING_TZ_LABEL, SLOT_STEP_MIN, todayIn, WORK_END_MIN, WORK_START_MIN } from "@/lib/scheduling";
import { customLinkError, type HrAssignment, INTERVIEW_DURATIONS, isManualProvider, manualLinkError, manualLinkHint, MEETING_PROVIDERS, providerIdOf, type MeetingProviderLabel, type ProviderId } from "@/lib/validation/interview";
import type { ProviderConfigDTO } from "@/lib/validation/meeting-providers";
import type { RankedInterviewer } from "@/lib/scheduling";
import { cn } from "@/lib/utils";

const TIMES = Array.from({ length: (WORK_END_MIN - WORK_START_MIN) / SLOT_STEP_MIN }, (_, i) => fromMin(WORK_START_MIN + i * SLOT_STEP_MIN));
const nextWorkingDay = () => {
  let d = addDays(todayIn(), 1);
  while (!isWorkingDay(d)) d = addDays(d, 1);
  return d;
};

type Slot = { time: string; free: boolean; reason?: string; message?: string };
type Availability = {
  /** technical: ranked interviewers; self: your own calendar, no suggestions; other: another HR's calendar */
  mode?: "technical" | "self" | "other";
  host?: { id: string; name: string } | null;
  requested: { date: string; time: string; duration: number; problem: string | null; free?: boolean; message?: string };
  suggestion: { interviewerId: string | null; interviewerName: string; date: string; time: string; exact: boolean; sameDay: boolean; note: string } | null;
  /** HR: every working-hour slot of one day with whether it can be booked */
  slots?: Slot[];
  alsoFree: { interviewerId: string; name: string }[];
  otherTimes: string[];
  ranked: (RankedInterviewer & { atRequested: { free: boolean; message?: string } })[];
};
type Selection = { interviewerId: string | null; interviewerName: string; date: string; time: string };

/** Debounced availability lookup (server ranks interviewers and searches up to 30 working days). */
function useAvailability(q: { applicationId?: string; kind: "Technical" | "HR"; date: string; time: string; duration: number; interviewerId?: string; excludeInterviewId?: string; assignment?: HrAssignment; hostUserId?: string; enabled: boolean }) {
  const [data, setData] = useState<Availability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [nonce, setNonce] = useState(0);
  const key = JSON.stringify(q);
  useEffect(() => {
    if (!q.enabled || !q.applicationId || !q.date || !q.time) return;
    const ctl = new AbortController();
    setLoading(true);
    const t = setTimeout(() => {
      const sp = new URLSearchParams({ applicationId: q.applicationId!, kind: q.kind, date: q.date, time: q.time, duration: String(q.duration) });
      if (q.interviewerId) sp.set("interviewerId", q.interviewerId);
      if (q.excludeInterviewId) sp.set("excludeInterviewId", q.excludeInterviewId);
      if (q.assignment) sp.set("assignment", q.assignment);
      if (q.hostUserId) sp.set("hostUserId", q.hostUserId);
      api<Availability>(`/api/interviews/availability?${sp}`, { signal: ctl.signal })
        .then((d) => (setData(d), setError(null)))
        .catch((e) => {
          if (ctl.signal.aborted) return;
          setData(null);
          setError(errorMessage(e));
        })
        .finally(() => !ctl.signal.aborted && setLoading(false));
    }, 250);
    return () => (clearTimeout(t), ctl.abort());
  }, [key, nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, loading, reload: () => setNonce((n) => n + 1) };
}

/** Full status for each meeting provider (used to show whether it is ready or what needs to be configured). */
function useProviderReadiness(open: boolean) {
  const [configs, setConfigs] = useState<Partial<Record<ProviderId, ProviderConfigDTO>> | null>(null);
  const [loading, setLoading] = useState(false);
  const reload = () => {
    setLoading(true);
    api<ProviderConfigDTO[]>("/api/settings/meeting-providers")
      .then((list) => setConfigs(Object.fromEntries(list.map((p) => [p.provider, p]))))
      .catch(() => setConfigs({}))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    if (!open) return;
    reload();
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [open]);
  return { configs, loading, reload };
}

function providerSetupMessage(provider: MeetingProviderLabel, pid: ProviderId, info?: ProviderConfigDTO): string {
  if (!info || !info.configured) {
    return `${provider} credentials are not configured yet. Add and save your ${provider} credentials in Settings → Meeting providers, then connect it before using automatic links.`;
  }
  if (info.status === "error") {
    return `${provider} has a connection error${info.statusMessage ? ` (${info.statusMessage})` : ""}. Fix and reconnect it in Settings → Meeting providers before using it.`;
  }
  if (info.status !== "connected") {
    return pid === "google"
      ? `${provider} credentials are saved, but the Google account is not connected yet. Open Settings → Meeting providers and authorize your Google account.`
      : `${provider} credentials are saved, but not connected yet. Open Settings → Meeting providers and test the connection.`;
  }
  if (!info.enabled) {
    return `${provider} is connected, but currently disabled. Enable it in Settings → Meeting providers to generate links automatically.`;
  }
  return `${provider} is not ready yet. Configure and connect it in Settings → Meeting providers.`;
}

function MeetingLinkField({
  provider,
  configs,
  loading,
  onReload,
  value,
  onChange,
  touched,
}: {
  provider: MeetingProviderLabel;
  configs: Partial<Record<ProviderId, ProviderConfigDTO>> | null;
  loading: boolean;
  onReload: () => void;
  value: string;
  onChange: (v: string) => void;
  touched: boolean;
}) {
  if (provider === "Onsite") return <p className="text-xs text-muted-foreground">Onsite interview: no meeting link is needed.</p>;
  if (isManualProvider(provider)) {
    const err = touched || value ? customLinkError(value) : null;
    return (
      <Field label="Meeting link (required)" error={err ?? undefined}>
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://meet.example.com/interview" inputMode="url" maxLength={500} />
        <span className="block text-[11px] text-muted-foreground">Enter the meeting URL you created for this interview (any https:// link).</span>
      </Field>
    );
  }
  const pid = providerIdOf(provider)!;
  if (configs === null)
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> Checking {provider} connection…
      </p>
    );
  const info = configs[pid];
  if (info?.ready)
    return (
      <p className="flex items-center gap-1.5 rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-xs text-success">
        <Video className="size-3.5" /> {provider} is connected: the meeting and its link are created automatically when you confirm.
      </p>
    );
  const err = touched || value ? manualLinkError(pid, value) : null;
  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-warning/40 bg-warning/10 p-3 text-xs">
        <p className="flex items-start gap-2 text-foreground">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>{providerSetupMessage(provider, pid, info)}</span>
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-xs">
            <Link href="/hr/settings?tab=meeting-providers" target="_blank" rel="noopener">
              <Settings2 className="size-3.5" /> Open Meeting Provider Settings <ExternalLink className="size-3" />
            </Link>
          </Button>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2.5 text-xs" onClick={onReload} disabled={loading}>
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} /> Check again
          </Button>
        </div>
      </div>
      <Field label={`${provider} meeting link (required)`} error={err ?? undefined}>
        <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={manualLinkHint(pid)} inputMode="url" maxLength={500} />
        <span className="block text-[11px] text-muted-foreground">Or paste a {provider} meeting link you created manually to schedule right away.</span>
      </Field>
    </div>
  );
}

/** Schedule an interview: technical (ranked interviewers) or HR (assign to yourself or another HR). */
export function ScheduleInterviewDialog(props: { open: boolean; onOpenChange: (o: boolean) => void; kind: "Technical" | "HR"; applicationId?: string }) {
  return props.kind === "HR" ? <HrScheduleDialog {...props} /> : <TechnicalScheduleDialog {...props} />;
}

function TechnicalScheduleDialog({ open, onOpenChange, kind, applicationId }: { open: boolean; onOpenChange: (o: boolean) => void; kind: "Technical" | "HR"; applicationId?: string }) {
  const db = useDb();
  const eligible = useMemo(
    () => db.applications.filter((a) => (kind === "Technical" ? a.stage === "Technical" : a.stage === "HR Round") && !db.interviews.some((i) => i.applicationId === a.id && i.kind === kind && i.status === "Scheduled")),
    [db, kind],
  );
  const [appId, setAppId] = useState("");
  const [date, setDate] = useState(nextWorkingDay());
  const [time, setTime] = useState("10:00");
  const [duration, setDuration] = useState(kind === "HR" ? 45 : 60);
  const [provider, setProvider] = useState<MeetingProviderLabel>("Google Meet");
  const [round, setRound] = useState(kind === "HR" ? "HR Interview" : "Technical Interview");
  const [link, setLink] = useState("");
  const [touched, setTouched] = useState(false);
  const [pick, setPick] = useState<Selection | null>(null);
  const [saving, setSaving] = useState(false);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    setNotes("");
    setAppId(applicationId ?? eligible[0]?.id ?? "");
    setDate(nextWorkingDay());
    setTime("10:00");
    setDuration(kind === "HR" ? 45 : 60);
    setRound(kind === "HR" ? "HR Interview" : "Technical Interview");
    setLink("");
    setTouched(false);
    setPick(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const { configs, loading: providersLoading, reload: reloadProviders } = useProviderReadiness(open);
  const av = useAvailability({ applicationId: appId, kind, date, time, duration, enabled: open });
  // Follow the server's suggestion whenever the request changes; HR can then pick something else.
  useEffect(() => {
    const sg = av.data?.suggestion;
    if (sg) setPick({ interviewerId: sg.interviewerId, interviewerName: sg.interviewerName, date: sg.date, time: sg.time });
    else setPick(null);
  }, [av.data]);

  const app = db.applications.find((a) => a.id === appId);
  const c = app ? sel.candidate(db, app.candidateId) : undefined;
  const job = app ? sel.job(db, app.jobId) : undefined;
  const pid = providerIdOf(provider);
  const isCustom = isManualProvider(provider);
  const needsLink = isCustom || (!!pid && configs !== null && !configs[pid]?.ready);
  const linkErr = isCustom ? customLinkError(link) : needsLink ? manualLinkError(pid!, link) : null;

  const confirm = async () => {
    setTouched(true);
    if (!app || !pick) return toast.error("Choose a candidate and an available slot.");
    if (linkErr) return toast.error(linkErr);
    setSaving(true);
    const r = await interviewActions.schedule({
      applicationId: app.id,
      kind,
      ...(kind === "Technical" && pick.interviewerId ? { interviewerId: pick.interviewerId } : {}),
      round: round.trim() || `${kind} Interview`,
      date: pick.date,
      time: pick.time,
      duration,
      provider,
      ...(needsLink ? { meetingLink: link.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
    setSaving(false);
    if (!r.ok) {
      toast.error(r.error);
      av.reload();
      return;
    }
    const mail = emailSummary(r.value.emails);
    (mail.ok ? toast.success : toast.warning)(`${round} scheduled with ${r.value.interview.interviewer} on ${r.value.interview.date} at ${r.value.interview.time} ${SCHEDULING_TZ_LABEL}. ${mail.text}`);
    onOpenChange(false);
  };

  const s = av.data?.suggestion;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Schedule {kind === "HR" ? "HR" : "technical"} interview</DialogTitle>
          <DialogDescription>
            {kind === "Technical"
              ? `Interviewers are ranked on skills, domain, experience and workload; the first free slot is suggested (Mon–Fri, 09:00–18:00 ${SCHEDULING_TZ_LABEL}).`
              : `HR interviews are hosted by you (${actorName()}); the first free slot in your calendar is suggested.`}
          </DialogDescription>
        </DialogHeader>

        {eligible.length === 0 && !applicationId ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No candidates are waiting for a{kind === "HR" ? "n HR" : " technical"} interview. Candidates appear here after {kind === "HR" ? "a positive technical interview" : "passing the assessment"}.
          </p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
            <div className="min-w-0 space-y-4">
              <Field label="Candidate">
                <FilterSelect
                  value={appId}
                  onChange={setAppId}
                  options={(applicationId ? db.applications.filter((a) => a.id === applicationId) : eligible).map((a) => ({ value: a.id, label: `${sel.candidateName(db, a.candidateId)} · ${sel.jobTitle(db, a.jobId)}` }))}
                />
              </Field>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
                <Field label="Preferred date">
                  <Input type="date" min={todayIn()} value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
                <Field label={`Time (${SCHEDULING_TZ_LABEL})`}>
                  <FilterSelect value={time} onChange={setTime} options={TIMES.map((t) => ({ value: t, label: t }))} />
                </Field>
                <Field label="Duration">
                  <FilterSelect value={String(duration)} onChange={(v) => setDuration(Number(v))} options={INTERVIEW_DURATIONS.map((v) => ({ value: String(v), label: `${v} min` }))} />
                </Field>
              </div>
              {!isWorkingDay(date) && <p className="text-xs text-warning">That date is a weekend; the next working day will be suggested.</p>}

              {av.loading && !av.data && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Finding the best interviewer and slot…
                </p>
              )}
              {av.error && (
                <p className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {av.error}
                </p>
              )}

              {s && (
                <div className={cn("rounded-lg border p-3 text-sm", s.exact ? "border-success/30 bg-success/5" : "border-warning/30 bg-warning/5")}>
                  <p className="flex items-center gap-1.5 font-medium">
                    {s.exact ? <CheckCircle2 className="size-4 text-success" /> : <CalendarClock className="size-4 text-warning" />}
                    Suggested: {s.interviewerName} · {s.date} at {s.time} {SCHEDULING_TZ_LABEL}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{s.note}</p>
                  {av.data!.otherTimes.length > 0 && pick && (
                    <div className="mt-2.5 space-y-1.5">
                      <p className="text-[11px] text-muted-foreground">Other free times on {s.date}:</p>
                      <div className="flex flex-wrap gap-1.5">
                        {[s.time, ...av.data!.otherTimes].sort().map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => setPick({ interviewerId: s.interviewerId, interviewerName: s.interviewerName, date: s.date, time: t })}
                            className={cn("rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors", pick.date === s.date && pick.time === t && pick.interviewerId === s.interviewerId ? "border-primary bg-ai text-primary-foreground" : "hover:border-primary/40")}
                          >
                            {t}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {kind === "Technical" && av.data && (
                <div>
                  <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                    <Sparkles className="size-4 text-primary" /> Interviewer ranking
                  </p>
                  <ul className="space-y-2">
                    {av.data.ranked.map((r, idx) => {
                      const chosen = pick?.interviewerId === r.id;
                      const canPickRequested = r.eligible && r.atRequested.free;
                      const canPickSuggested = r.eligible && s && (s.interviewerId === r.id || av.data!.alsoFree.some((x) => x.interviewerId === r.id));
                      const selectable = canPickRequested || !!canPickSuggested;
                      return (
                        <li key={r.id}>
                          <button
                            type="button"
                            disabled={!selectable}
                            onClick={() =>
                              setPick(canPickSuggested && s ? { interviewerId: r.id, interviewerName: r.name, date: s.date, time: s.time } : { interviewerId: r.id, interviewerName: r.name, date, time })
                            }
                            className={cn("flex w-full items-start gap-3 rounded-lg border p-3 text-left transition", chosen && "border-primary bg-accent/50", selectable && !chosen && "hover:border-primary/40", !r.eligible && "opacity-60")}
                          >
                            <Initials name={r.name} />
                            <div className="min-w-0 flex-1">
                              <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                                {r.name}
                                {idx === 0 && r.eligible && <span className="rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success">Best match</span>}
                                {!r.eligible && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">Not eligible</span>}
                                {r.eligible && !r.atRequested.free && <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning">Busy at {time}</span>}
                              </p>
                              <p className="text-xs text-muted-foreground">{r.title}</p>
                              <p className="mt-1 text-[11px] text-muted-foreground">{r.eligible ? r.reasons.join(" · ") : r.ineligibleReason}</p>
                              {r.eligible && !r.atRequested.free && r.atRequested.message && <p className="text-[11px] text-warning">{r.atRequested.message}</p>}
                            </div>
                            <span className="font-mono text-lg font-semibold" title={`skills ${r.breakdown.skills} · candidate ${r.breakdown.candidateSkills} · domain ${r.breakdown.domain} · seniority ${r.breakdown.seniority} · load ${r.breakdown.load}`}>
                              {r.score}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                    {av.data.ranked.length === 0 && <li className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">No interviewers yet. Add interviewers on the Interviewers page.</li>}
                  </ul>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-end">
                <Field label="Round name">
                  <Input value={round} maxLength={120} onChange={(e) => setRound(e.target.value)} />
                </Field>
                <Field label="Meeting provider">
                  <FilterSelect
                    value={provider}
                    onChange={(v) => (setProvider(v as MeetingProviderLabel), setTouched(false))}
                    options={MEETING_PROVIDERS.map((p) => {
                      const id = providerIdOf(p);
                      const status = id && configs ? (configs[id]?.ready ? " · connected" : " · not connected") : "";
                      return { value: p, label: p === "Onsite" ? "Onsite (office)" : p === "Other / Manual" ? "Other / Manual link" : `${p}${status}` };
                    })}
                  />
                </Field>
              </div>
              <MeetingLinkField provider={provider} configs={configs} loading={providersLoading} onReload={reloadProviders} value={link} onChange={setLink} touched={touched} />
              <NotesField value={notes} onChange={setNotes} />
            </div>

            <aside className="space-y-4 lg:sticky lg:top-0 lg:self-start">
              <div className="rounded-xl border bg-muted/30 p-4 text-sm">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Booking</p>
                <p className="font-medium break-words">{round || `${kind} Interview`}</p>
                <p className="text-xs text-muted-foreground break-words">
                  {c?.name ?? "—"} · {job?.title ?? "—"}
                </p>
                {pick ? (
                  <div className="mt-3 space-y-1 text-xs">
                    <p>
                      {pick.date} · {pick.time} {SCHEDULING_TZ_LABEL} · {duration} min
                    </p>
                    <p>With {kind === "HR" ? actorName() : pick.interviewerName}</p>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-muted-foreground">No slot selected yet.</p>
                )}
                <p className="mt-3 flex items-start gap-1.5 text-[11px] text-muted-foreground">
                  <Link2 className="mt-0.5 size-3 shrink-0" />
                  <span className="break-all">
                    {provider === "Onsite" ? "Onsite · office" : needsLink ? (link.trim() || "Paste the meeting link") : `${provider} link generated on confirm`}
                  </span>
                </p>
                <p className="mt-3 text-[11px] text-muted-foreground">The candidate and the interviewer are emailed once the interview is saved.</p>
              </div>
            </aside>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={!app || !pick || saving || av.loading || (needsLink && !!linkErr && touched)}>
            {saving && <Loader2 className="size-4 animate-spin" />} Confirm schedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function RescheduleDialog({ interview, onOpenChange }: { interview: Interview | null; onOpenChange: (o: boolean) => void }) {
  if (interview?.kind === "HR") return <HrRescheduleDialog key={interview.id} interview={interview} onOpenChange={onOpenChange} />;
  return <TechnicalRescheduleDialog interview={interview} onOpenChange={onOpenChange} />;
}

function TechnicalRescheduleDialog({ interview, onOpenChange }: { interview: Interview | null; onOpenChange: (o: boolean) => void }) {
  const db = useDb();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [reason, setReason] = useState("");
  const [link, setLink] = useState("");
  const [reassign, setReassign] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!interview) return;
    const today = todayIn();
    setDate(interview.date < today || !isWorkingDay(interview.date) ? nextWorkingDay() : interview.date);
    setTime(TIMES.includes(interview.time) ? interview.time : "10:00");
    setReason("");
    setLink(interview.meetingSource === "manual" ? (interview.meetingLink ?? "") : "");
    setReassign("");
  }, [interview]);
  const technical = interview?.kind === "Technical";
  const av = useAvailability({
    applicationId: interview?.applicationId,
    kind: interview?.kind ?? "Technical",
    date,
    time,
    duration: interview?.duration ?? 60,
    interviewerId: technical ? reassign || interview?.interviewerId : undefined,
    excludeInterviewId: interview?.id,
    enabled: !!interview,
  });
  const [allRanked, setAllRanked] = useState<RankedInterviewer[]>([]);
  useEffect(() => {
    if (!interview || !technical) return;
    api<{ ranked: RankedInterviewer[] }>(`/api/interviews/interviewers?applicationId=${encodeURIComponent(interview.applicationId)}`)
      .then((d) => setAllRanked(d.ranked.filter((r) => r.eligible)))
      .catch(() => setAllRanked([]));
  }, [interview?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!interview) return null;
  const manualPid = interview.meetingSource === "manual" ? providerIdOf(interview.provider) : null;
  const isCustomManual = interview.meetingSource === "manual" && isManualProvider(interview.provider);
  const linkErr = manualPid ? manualLinkError(manualPid, link) : isCustomManual ? customLinkError(link) : null;
  const s = av.data?.suggestion;
  const exactFree = !!s?.exact;

  const submit = async (d = date, t = time) => {
    if (reason.trim().length < 3) return toast.error("Give a short reason for the change.");
    if (linkErr) return toast.error(linkErr);
    setSaving(true);
    const r = await interviewActions.reschedule(interview.id, {
      date: d,
      time: t,
      reason: reason.trim(),
      ...(technical && reassign && reassign !== interview.interviewerId ? { interviewerId: reassign } : {}),
      ...(manualPid ? { meetingLink: link.trim() } : {}),
    });
    setSaving(false);
    if (!r.ok) {
      toast.error(r.error);
      av.reload();
      return;
    }
    const mail = emailSummary(r.value.emails);
    (mail.ok ? toast.success : toast.warning)(`Interview moved to ${r.value.interview.date} at ${r.value.interview.time} ${SCHEDULING_TZ_LABEL}${interview.meetingSource && ["google", "zoom", "teams"].includes(interview.meetingSource) ? `; the ${interview.provider} meeting was updated` : ""}. ${mail.text}`);
    onOpenChange(false);
  };

  return (
    <Dialog open={!!interview} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Reschedule interview</DialogTitle>
          <DialogDescription>
            {sel.candidateName(db, interview.candidateId)} · {interview.round} with {interview.interviewer} (currently {interview.date} {interview.time} {SCHEDULING_TZ_LABEL})
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <Field label="New date">
            <Input type="date" min={todayIn()} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label={`New time (${SCHEDULING_TZ_LABEL})`}>
            <FilterSelect value={time} onChange={setTime} options={TIMES.map((t) => ({ value: t, label: t }))} />
          </Field>
        </div>
        {technical && allRanked.length > 1 && (
          <Field label="Interviewer">
            <FilterSelect value={reassign || interview.interviewerId} onChange={setReassign} options={allRanked.map((r) => ({ value: r.id, label: `${r.name}${r.id === interview.interviewerId ? " (current)" : ""} · ${r.score}` }))} />
          </Field>
        )}
        {manualPid && (
          <Field label={`${interview.provider} meeting link`} error={link ? (linkErr ?? undefined) : undefined}>
            <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder={manualLinkHint(manualPid)} maxLength={500} />
          </Field>
        )}
        <Field label="Reason (shared in the history)">
          <Textarea rows={2} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Candidate requested a later time" />
        </Field>
        {av.loading && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Checking availability…
          </p>
        )}
        {av.error && (
          <p className="flex items-start gap-1.5 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {av.error}
          </p>
        )}
        {s && !av.loading && (
          exactFree ? (
            <p className="flex items-center gap-1.5 text-xs text-success">
              <CheckCircle2 className="size-3.5" /> {s.interviewerName} and the candidate are free at that time.
            </p>
          ) : (
            <div className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs">
              <p className="font-medium">{s.note}</p>
              <p className="mt-1">
                Nearest free slot: <b>{s.date} at {s.time}</b> with {s.interviewerName}.
              </p>
              <Button size="sm" variant="outline" className="mt-2" onClick={() => (setDate(s.date), setTime(s.time))}>
                Use this slot
              </Button>
            </div>
          )
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Keep current time
          </Button>
          <Button disabled={!exactFree || saving || av.loading || reason.trim().length < 3 || !!linkErr} onClick={() => submit()}>
            {saving && <Loader2 className="size-4 animate-spin" />} Reschedule
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CancelInterviewDialog({ interview, onOpenChange }: { interview: Interview | null; onOpenChange: (o: boolean) => void }) {
  const db = useDb();
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [canForce, setCanForce] = useState(false);
  useEffect(() => (setReason(""), setCanForce(false)), [interview]);
  if (!interview) return null;
  const auto = !!interview.meetingSource && ["google", "zoom", "teams"].includes(interview.meetingSource);
  const run = async (force = false) => {
    setSaving(true);
    const r = await interviewActions.cancel(interview.id, { reason: reason.trim(), ...(force && { force: true }) });
    setSaving(false);
    if (!r.ok) {
      setCanForce(!!r.canForce);
      return toast.error(r.error);
    }
    const mail = emailSummary(r.value.emails);
    if (r.value.warning) toast.warning(r.value.warning);
    (mail.ok ? toast.success : toast.warning)(`Interview cancelled${auto && !r.value.warning ? `; the ${interview.provider} meeting was removed` : ""}. ${mail.text}`);
    onOpenChange(false);
  };
  return (
    <Dialog open={!!interview} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel interview?</DialogTitle>
          <DialogDescription>
            {sel.candidateName(db, interview.candidateId)} · {interview.round} on {interview.date} at {interview.time} {SCHEDULING_TZ_LABEL} with {interview.interviewer}.
            {auto && ` The ${interview.provider} meeting will be removed too.`}
          </DialogDescription>
        </DialogHeader>
        <Field label="Reason (required, sent to the interviewer)">
          <Textarea rows={3} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Candidate requested a different week" />
        </Field>
        {canForce && (
          <p className="rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs">
            The {interview.provider} meeting couldn&apos;t be removed. You can try again, or cancel the interview anyway and delete the meeting in {interview.provider} yourself.
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Keep interview
          </Button>
          {canForce && (
            <Button variant="outline" disabled={saving || reason.trim().length < 5} onClick={() => run(true)}>
              Cancel anyway
            </Button>
          )}
          <Button variant="destructive" disabled={saving || reason.trim().length < 5} onClick={() => run(false)}>
            {saving && <Loader2 className="size-4 animate-spin" />} {canForce ? "Try again" : "Cancel interview"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ================================================================== */
/* HR interviews: assign to myself (manual slots) or another HR          */
/* ================================================================== */
function NotesField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Interview notes (optional)">
      <Textarea rows={2} maxLength={1000} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Context for the interviewer: topics to cover, things to verify…" />
      <span className="block text-[11px] text-muted-foreground">Shared with the interviewer only, never with the candidate.</span>
    </Field>
  );
}

/** Every working-hour slot of a day: free ones can be picked, past or booked ones are disabled with the reason. */
function SlotPicker({ slots, value, onPick, date }: { slots: Slot[]; value: string | null; onPick: (t: string) => void; date: string }) {
  const free = slots.filter((x) => x.free).length;
  return (
    <div>
      <p className="mb-1.5 text-xs text-muted-foreground">
        {date} · {free ? `${free} of ${slots.length} slots available` : "no free slots this day"} ({SCHEDULING_TZ_LABEL})
      </p>
      <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6" role="listbox" aria-label={`Time slots on ${date}`}>
        {slots.map((x) => (
          <button
            key={x.time}
            type="button"
            role="option"
            aria-selected={value === x.time}
            disabled={!x.free}
            title={x.free ? `Book ${x.time}` : x.message}
            onClick={() => onPick(x.time)}
            className={cn(
              "rounded-md border px-2 py-1.5 font-mono text-xs transition",
              value === x.time ? "border-primary bg-ai text-primary-foreground" : x.free ? "hover:border-primary/50" : "cursor-not-allowed bg-muted/50 text-muted-foreground line-through opacity-60",
            )}
          >
            {x.time}
          </button>
        ))}
      </div>
      {!free && <p className="mt-1.5 text-xs text-warning">Pick another date: every slot is past, booked or outside working hours.</p>}
    </div>
  );
}

/** Searchable list of the other HR users who can host the interview. */
function HostPicker({ value, onChange, exclude }: { value: string; onChange: (id: string, name: string) => void; exclude?: string | null }) {
  const { hosts, error } = useHrHosts(true);
  const [open, setOpen] = useState(false);
  const list = (hosts ?? []).filter((h) => h.id !== exclude);
  const current = list.find((h) => h.id === value);
  return (
    <Field label="HR interviewer">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
            {current ? (
              <span className="truncate">
                {current.name} <span className="text-muted-foreground">· {current.title || current.role.toUpperCase()}</span>
              </span>
            ) : (
              <span className="text-muted-foreground">{hosts === null ? "Loading HR users…" : "Search HR users…"}</span>
            )}
            <ChevronsUpDown className="size-4 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
          <Command>
            <CommandInput placeholder="Search by name or email…" />
            <CommandList>
              <CommandEmpty>{error ?? "No other active HR users."}</CommandEmpty>
              <CommandGroup>
                {list.map((h) => (
                  <CommandItem key={h.id} value={`${h.name} ${h.email}`} onSelect={() => (onChange(h.id, h.name), setOpen(false))}>
                    <Initials name={h.name} className="size-6 text-[10px]" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{h.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {h.title || h.role.toUpperCase()} · {h.upcoming} upcoming
                      </p>
                    </div>
                    {h.id === value && <Check className="size-4 text-primary" />}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {hosts && list.length === 0 && <span className="block text-[11px] text-muted-foreground">No other active HR users yet. Use “Assign to myself”, or ask an admin to add HR accounts.</span>}
    </Field>
  );
}

/** Inline assignment choice (no tabs): host it yourself or hand it to another HR. */
function AssignmentCards({ value, onChange, me, disabledOther }: { value: HrAssignment; onChange: (a: HrAssignment) => void; me: string; disabledOther?: string }) {
  const card = (a: HrAssignment, title: string, body: React.ReactNode, icon: React.ReactNode, disabled?: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={value === a}
      disabled={!!disabled}
      title={disabled}
      onClick={() => onChange(a)}
      className={cn("flex flex-1 items-start gap-3 rounded-lg border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50", value === a ? "border-primary bg-accent/50 ring-1 ring-primary/30" : "hover:border-primary/40")}
    >
      <span className={cn("mt-0.5 grid size-7 shrink-0 place-items-center rounded-full", value === a ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>{icon}</span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="block text-xs text-muted-foreground">{body}</span>
      </span>
    </button>
  );
  return (
    <div className="flex flex-col gap-2 sm:flex-row" role="radiogroup" aria-label="Assignment">
      {card(
        "self",
        "Assign to myself",
        <>
          {me} <span className="rounded bg-primary/10 px-1 text-[10px] font-semibold text-primary">You</span> · pick any free slot
        </>,
        <UserRound className="size-4" />,
      )}
      {card("other", "Assign to another HR", "Their availability decides the suggested slot", <Users className="size-4" />, disabledOther)}
    </div>
  );
}

function HrScheduleDialog({ open, onOpenChange, applicationId }: { open: boolean; onOpenChange: (o: boolean) => void; applicationId?: string }) {
  const db = useDb();
  const me = useViewer();
  const eligible = useMemo(() => db.applications.filter((a) => a.stage === "HR Round" && !a.hrEvaluation && !db.interviews.some((i) => i.applicationId === a.id && i.kind === "HR" && i.status === "Scheduled")), [db]);
  const [appId, setAppId] = useState("");
  const [assignment, setAssignment] = useState<HrAssignment>("self");
  const [host, setHost] = useState<{ id: string; name: string } | null>(null);
  const [date, setDate] = useState(nextWorkingDay());
  const [time, setTime] = useState("10:00");
  const [duration, setDuration] = useState(45);
  const [provider, setProvider] = useState<MeetingProviderLabel>("Google Meet");
  const [round, setRound] = useState("HR Interview");
  const [link, setLink] = useState("");
  const [notes, setNotes] = useState("");
  const [touched, setTouched] = useState(false);
  const [pick, setPick] = useState<{ date: string; time: string } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAppId(applicationId ?? eligible[0]?.id ?? "");
    setAssignment("self");
    setHost(null);
    setDate(nextWorkingDay());
    setTime("10:00");
    setDuration(45);
    setRound("HR Interview");
    setLink("");
    setNotes("");
    setTouched(false);
    setPick(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Switching assignment invalidates the chosen interviewer and slot.
  const switchAssignment = (a: HrAssignment) => {
    if (a === assignment) return;
    setAssignment(a);
    setHost(null);
    setPick(null);
  };

  const { configs, loading: providersLoading, reload: reloadProviders } = useProviderReadiness(open);
  const ready = assignment === "self" || !!host;
  const av = useAvailability({ applicationId: appId, kind: "HR", date, time, duration, assignment, hostUserId: assignment === "other" ? host?.id : undefined, enabled: open && ready });
  useEffect(() => {
    // another HR: follow the server's suggestion; myself: nothing is preselected except a still-free choice
    if (!av.data) return setPick(null);
    if (av.data.mode === "other" && av.data.suggestion) setPick({ date: av.data.suggestion.date, time: av.data.suggestion.time });
    if (av.data.mode === "self") setPick((p) => (p && p.date === date && av.data!.slots?.some((x) => x.time === p.time && x.free) ? p : null));
  }, [av.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const app = db.applications.find((a) => a.id === appId);
  const c = app ? sel.candidate(db, app.candidateId) : undefined;
  const job = app ? sel.job(db, app.jobId) : undefined;
  const pid = providerIdOf(provider);
  const isCustom = isManualProvider(provider);
  const needsLink = isCustom || (!!pid && configs !== null && !configs[pid]?.ready);
  const linkErr = isCustom ? customLinkError(link) : needsLink ? manualLinkError(pid!, link) : null;
  const hostName = assignment === "self" ? me.name : (host?.name ?? "");
  const s = av.data?.suggestion;
  const slotsDay = av.data?.mode === "other" ? (s?.date ?? date) : date;

  const confirm = async () => {
    setTouched(true);
    if (!app || !pick) return toast.error("Choose an available slot.");
    if (assignment === "other" && !host) return toast.error("Choose the HR interviewer.");
    if (linkErr) return toast.error(linkErr);
    setSaving(true);
    const r = await interviewActions.schedule({
      applicationId: app.id,
      kind: "HR",
      assignment,
      ...(assignment === "other" && host ? { hostUserId: host.id } : {}),
      round: round.trim() || "HR Interview",
      date: pick.date,
      time: pick.time,
      duration,
      provider,
      ...(needsLink ? { meetingLink: link.trim() } : {}),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    });
    setSaving(false);
    if (!r.ok) {
      toast.error(r.error);
      av.reload();
      return;
    }
    const mail = emailSummary(r.value.emails, assignment === "self");
    (mail.ok ? toast.success : toast.warning)(`${round} scheduled with ${assignment === "self" ? "you" : r.value.interview.interviewer} on ${r.value.interview.date} at ${r.value.interview.time} ${SCHEDULING_TZ_LABEL}. ${mail.text}`);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Schedule HR interview</DialogTitle>
          <DialogDescription>Host it yourself and pick any free slot, or assign another HR and use their availability (Mon–Fri, 09:00–18:00 {SCHEDULING_TZ_LABEL}).</DialogDescription>
        </DialogHeader>

        {eligible.length === 0 && !applicationId ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">No candidates are waiting for an HR interview. Candidates appear here after a positive technical interview.</p>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Candidate" className="sm:col-span-2">
                  {applicationId ? (
                    <Input readOnly value={c?.name ?? ""} />
                  ) : (
                    <FilterSelect value={appId} onChange={(v) => (setAppId(v), setPick(null))} options={eligible.map((a) => ({ value: a.id, label: sel.candidateName(db, a.candidateId) }))} />
                  )}
                </Field>
                <Field label="Interview type">
                  <Input readOnly value="HR Interview" />
                </Field>
                <Field label="Job title" className="sm:col-span-3">
                  <Input readOnly value={job?.title ?? ""} />
                </Field>
              </div>

              <AssignmentCards value={assignment} onChange={switchAssignment} me={me.name} />
              {assignment === "other" && <HostPicker value={host?.id ?? ""} onChange={(id, name) => (setHost({ id, name }), setPick(null))} />}

              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Interview date">
                  <Input type="date" min={todayIn()} value={date} onChange={(e) => (setDate(e.target.value), setPick(null))} />
                </Field>
                {assignment === "other" && (
                  <Field label={`Preferred time (${SCHEDULING_TZ_LABEL})`}>
                    <FilterSelect value={time} onChange={setTime} options={TIMES.map((t) => ({ value: t, label: t }))} />
                  </Field>
                )}
                <Field label="Duration">
                  <FilterSelect value={String(duration)} onChange={(v) => (setDuration(Number(v)), setPick(null))} options={INTERVIEW_DURATIONS.map((v) => ({ value: String(v), label: `${v} min` }))} />
                </Field>
              </div>
              {!isWorkingDay(date) && <p className="text-xs text-warning">That date is a weekend{assignment === "other" ? "; the next working day will be suggested." : ". Pick a weekday."}</p>}

              {!ready ? (
                <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">Choose the HR interviewer to see their available slots.</p>
              ) : av.loading && !av.data ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> {assignment === "self" ? "Loading your calendar…" : `Checking ${host?.name}'s availability…`}
                </p>
              ) : null}
              {ready && av.error && (
                <p className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" /> {av.error}
                </p>
              )}

              {ready && av.data?.mode === "other" && s && (
                <div className={cn("rounded-lg border p-3 text-sm", s.exact ? "border-success/30 bg-success/5" : "border-warning/30 bg-warning/5")}>
                  <p className="flex items-center gap-1.5 font-medium">
                    {s.exact ? <CheckCircle2 className="size-4 text-success" /> : <CalendarClock className="size-4 text-warning" />}
                    Suggested: {s.date} at {s.time} {SCHEDULING_TZ_LABEL} with {s.interviewerName}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{s.note}</p>
                </div>
              )}
              {ready && av.data?.slots && <SlotPicker slots={av.data.slots} date={slotsDay} value={pick?.date === slotsDay ? pick.time : null} onPick={(t) => setPick({ date: slotsDay, time: t })} />}

              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Round name">
                  <Input value={round} maxLength={120} onChange={(e) => setRound(e.target.value)} />
                </Field>
                <Field label="Meeting provider">
                  <FilterSelect
                    value={provider}
                    onChange={(v) => (setProvider(v as MeetingProviderLabel), setTouched(false))}
                    options={MEETING_PROVIDERS.map((p) => {
                      const id = providerIdOf(p);
                      const status = id && configs ? (configs[id]?.ready ? " · connected" : " · not connected") : "";
                      return { value: p, label: p === "Onsite" ? "Onsite (office)" : p === "Other / Manual" ? "Other / Manual link" : `${p}${status}` };
                    })}
                  />
                </Field>
              </div>
              <MeetingLinkField provider={provider} configs={configs} loading={providersLoading} onReload={reloadProviders} value={link} onChange={setLink} touched={touched} />
              <NotesField value={notes} onChange={setNotes} />
            </div>

            <aside className="space-y-4">
              <div className="rounded-xl border bg-muted/30 p-4 text-sm">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Booking</p>
                <p className="font-medium">{round || "HR Interview"}</p>
                <p className="text-xs text-muted-foreground">
                  {c?.name ?? "—"} · {job?.title ?? "—"}
                </p>
                <p className="mt-2 text-xs">
                  With {hostName || "—"}
                  {assignment === "self" && <span className="ml-1 rounded bg-primary/10 px-1 text-[10px] font-semibold text-primary">You</span>}
                </p>
                <p className="mt-1 text-xs">{pick ? `${pick.date} · ${pick.time} ${SCHEDULING_TZ_LABEL} · ${duration} min` : <span className="text-muted-foreground">No slot selected yet.</span>}</p>
                <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Link2 className="size-3 shrink-0" />
                  {provider === "Onsite" ? "Onsite · office" : needsLink ? link.trim() || "Paste the meeting link" : `${provider} link generated on confirm`}
                </p>
                <p className="mt-3 text-[11px] text-muted-foreground">
                  {assignment === "self" ? "The candidate is emailed the invitation and you get an organizer copy." : "The candidate and the assigned HR are emailed. You stay responsible for the final decision."}
                </p>
              </div>
            </aside>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={!app || !pick || saving || av.loading || (assignment === "other" && !host) || (needsLink && !!linkErr && touched)}>
            {saving && <Loader2 className="size-4 animate-spin" />} Schedule interview
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Reschedule or reassign an HR interview, keeping the assignment's slot rules (manual for yourself, availability for others). */
function HrRescheduleDialog({ interview, onOpenChange }: { interview: Interview; onOpenChange: (o: boolean) => void }) {
  const db = useDb();
  const me = useViewer();
  const canReassign = me.role === "admin" || interview.responsibleUserId === me.id;
  const initial: HrAssignment = interview.hostUserId === me.id ? "self" : "other";
  const [assignment, setAssignment] = useState<HrAssignment>(initial);
  const [host, setHost] = useState<{ id: string; name: string } | null>(initial === "other" && interview.hostUserId ? { id: interview.hostUserId, name: interview.interviewer } : null);
  const [date, setDate] = useState(() => (interview.date < todayIn() || !isWorkingDay(interview.date) ? nextWorkingDay() : interview.date));
  const [time, setTime] = useState(TIMES.includes(interview.time) ? interview.time : "10:00");
  const [pick, setPick] = useState<{ date: string; time: string } | null>(null);
  const [reason, setReason] = useState("");
  const [link, setLink] = useState(interview.meetingSource === "manual" ? (interview.meetingLink ?? "") : "");
  const [saving, setSaving] = useState(false);

  const switchAssignment = (a: HrAssignment) => {
    if (a === assignment) return;
    setAssignment(a);
    setHost(null);
    setPick(null);
  };
  const ready = assignment === "self" || !!host;
  const av = useAvailability({
    applicationId: interview.applicationId,
    kind: "HR",
    date,
    time,
    duration: interview.duration,
    assignment,
    hostUserId: assignment === "other" ? host?.id : undefined,
    excludeInterviewId: interview.id,
    enabled: ready,
  });
  useEffect(() => {
    if (!av.data) return setPick(null);
    if (av.data.mode === "other" && av.data.suggestion) setPick({ date: av.data.suggestion.date, time: av.data.suggestion.time });
    if (av.data.mode === "self") setPick((p) => (p && p.date === date && av.data!.slots?.some((x) => x.time === p.time && x.free) ? p : null));
  }, [av.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const manualPid = interview.meetingSource === "manual" ? providerIdOf(interview.provider) : null;
  const isCustomManual = interview.meetingSource === "manual" && isManualProvider(interview.provider);
  const linkErr = manualPid ? manualLinkError(manualPid, link) : isCustomManual ? customLinkError(link) : null;
  const s = av.data?.suggestion;
  const slotsDay = av.data?.mode === "other" ? (s?.date ?? date) : date;
  const newHostId = assignment === "self" ? me.id : host?.id;
  const reassigning = newHostId !== interview.hostUserId;
  const sameSlot = pick?.date === interview.date && pick?.time === interview.time;

  const submit = async () => {
    if (!pick) return toast.error("Choose an available slot.");
    if (reason.trim().length < 3) return toast.error("Give a short reason for the change.");
    if (linkErr) return toast.error(linkErr);
    setSaving(true);
    const r = await interviewActions.reschedule(interview.id, {
      date: pick.date,
      time: pick.time,
      reason: reason.trim(),
      ...(reassigning ? { assignment, ...(assignment === "other" && host ? { hostUserId: host.id } : {}) } : {}),
      ...(manualPid || isCustomManual ? { meetingLink: link.trim() } : {}),
    });
    setSaving(false);
    if (!r.ok) {
      toast.error(r.error);
      av.reload();
      return;
    }
    const mail = emailSummary(r.value.emails, assignment === "self");
    (mail.ok ? toast.success : toast.warning)(`${reassigning ? `Reassigned to ${assignment === "self" ? "you" : r.value.interview.interviewer}` : "Interview updated"}: ${r.value.interview.date} at ${r.value.interview.time} ${SCHEDULING_TZ_LABEL}. ${mail.text}`);
    onOpenChange(false);
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Reschedule or reassign HR interview</DialogTitle>
          <DialogDescription>
            {sel.candidateName(db, interview.candidateId)} · {interview.round} with {interview.hostUserId === me.id ? "you" : interview.interviewer} (currently {interview.date} {interview.time} {SCHEDULING_TZ_LABEL})
          </DialogDescription>
        </DialogHeader>
        {canReassign ? (
          <>
            <AssignmentCards value={assignment} onChange={switchAssignment} me={me.name} />
            {assignment === "other" && <HostPicker value={host?.id ?? ""} onChange={(id, name) => (setHost({ id, name }), setPick(null))} />}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">Only the responsible HR ({interview.responsibleName ?? "—"}) or an admin can reassign this interview; you can change its time.</p>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">
            <Input type="date" min={todayIn()} value={date} onChange={(e) => (setDate(e.target.value), setPick(null))} />
          </Field>
          {assignment === "other" && (
            <Field label={`Preferred time (${SCHEDULING_TZ_LABEL})`}>
              <FilterSelect value={time} onChange={setTime} options={TIMES.map((t) => ({ value: t, label: t }))} />
            </Field>
          )}
        </div>
        {ready && av.loading && !av.data && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" /> Checking availability…
          </p>
        )}
        {ready && av.error && (
          <p className="flex items-start gap-1.5 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {av.error}
          </p>
        )}
        {ready && av.data?.mode === "other" && s && <p className={cn("text-xs", s.exact ? "text-success" : "text-warning")}>{s.exact ? `${s.interviewerName} and the candidate are free at that time.` : `${s.note} Suggested: ${s.date} at ${s.time}.`}</p>}
        {ready && av.data?.slots && <SlotPicker slots={av.data.slots} date={slotsDay} value={pick?.date === slotsDay ? pick.time : null} onPick={(t) => setPick({ date: slotsDay, time: t })} />}
        {(manualPid || isCustomManual) && (
          <Field label={`${interview.provider} meeting link`} error={link ? (linkErr ?? undefined) : undefined}>
            <Input value={link} onChange={(e) => setLink(e.target.value)} placeholder={manualPid ? manualLinkHint(manualPid) : "https://…"} maxLength={500} />
          </Field>
        )}
        <Field label="Reason (shared in the history)">
          <Textarea rows={2} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Candidate requested a later time" />
        </Field>
        {sameSlot && !reassigning && link === (interview.meetingLink ?? "") && <p className="text-xs text-muted-foreground">Pick a different slot, interviewer or link.</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Keep as is
          </Button>
          <Button disabled={!pick || saving || av.loading || !ready || reason.trim().length < 3 || !!linkErr} onClick={submit}>
            {saving && <Loader2 className="size-4 animate-spin" />} {reassigning ? "Reassign" : "Reschedule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
