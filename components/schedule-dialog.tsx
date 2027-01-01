"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, CalendarClock, CheckCircle2, ExternalLink, Link2, Loader2, RefreshCw, Settings2, Sparkles, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FilterSelect, Initials } from "@/components/ui-kit";
import { api, errorMessage } from "@/lib/api-client";
import { actorName, emailSummary, interviewActions, sel, useDb } from "@/lib/mock/store";
import type { Interview } from "@/lib/mock/types";
import { addDays, fromMin, isWorkingDay, SCHEDULING_TZ_LABEL, SLOT_STEP_MIN, todayIn, WORK_END_MIN, WORK_START_MIN } from "@/lib/scheduling";
import { customLinkError, INTERVIEW_DURATIONS, isManualProvider, manualLinkError, manualLinkHint, MEETING_PROVIDERS, providerIdOf, type MeetingProviderLabel, type ProviderId } from "@/lib/validation/interview";
import type { ProviderConfigDTO } from "@/lib/validation/meeting-providers";
import type { RankedInterviewer } from "@/lib/scheduling";
import { cn } from "@/lib/utils";

const TIMES = Array.from({ length: (WORK_END_MIN - WORK_START_MIN) / SLOT_STEP_MIN }, (_, i) => fromMin(WORK_START_MIN + i * SLOT_STEP_MIN));
const nextWorkingDay = () => {
  let d = addDays(todayIn(), 1);
  while (!isWorkingDay(d)) d = addDays(d, 1);
  return d;
};

type Availability = {
  requested: { date: string; time: string; duration: number; problem: string | null };
  suggestion: { interviewerId: string | null; interviewerName: string; date: string; time: string; exact: boolean; sameDay: boolean; note: string };
  alsoFree: { interviewerId: string; name: string }[];
  otherTimes: string[];
  ranked: (RankedInterviewer & { atRequested: { free: boolean; message?: string } })[];
};
type Selection = { interviewerId: string | null; interviewerName: string; date: string; time: string };

/** Debounced availability lookup (server ranks interviewers and searches up to 30 working days). */
function useAvailability(q: { applicationId?: string; kind: "Technical" | "HR"; date: string; time: string; duration: number; interviewerId?: string; excludeInterviewId?: string; enabled: boolean }) {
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

export function ScheduleInterviewDialog({ open, onOpenChange, kind, applicationId }: { open: boolean; onOpenChange: (o: boolean) => void; kind: "Technical" | "HR"; applicationId?: string }) {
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

  useEffect(() => {
    if (!open) return;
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
    if (av.data) setPick({ interviewerId: av.data.suggestion.interviewerId, interviewerName: av.data.suggestion.interviewerName, date: av.data.suggestion.date, time: av.data.suggestion.time });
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
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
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
                <Field label="Preferred date">
                  <Input type="date" min={todayIn()} value={date} onChange={(e) => setDate(e.target.value)} />
                </Field>
                <Field label={`Preferred time (${SCHEDULING_TZ_LABEL})`}>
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
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      <span className="mr-1 text-[11px] text-muted-foreground">Other free times on {s.date}:</span>
                      {[s.time, ...av.data!.otherTimes].sort().map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setPick({ interviewerId: s.interviewerId, interviewerName: s.interviewerName, date: s.date, time: t })}
                          className={cn("rounded-md border px-2 py-0.5 font-mono text-[11px]", pick.date === s.date && pick.time === t && pick.interviewerId === s.interviewerId ? "border-primary bg-ai text-primary-foreground" : "hover:border-primary/40")}
                        >
                          {t}
                        </button>
                      ))}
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
            </div>

            <aside className="space-y-4">
              <div className="rounded-xl border bg-muted/30 p-4 text-sm">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Booking</p>
                <p className="font-medium">{round || `${kind} Interview`}</p>
                <p className="text-xs text-muted-foreground">
                  {c?.name ?? "—"} · {job?.title ?? "—"}
                </p>
                {pick ? (
                  <>
                    <p className="mt-2 text-xs">
                      {pick.date} · {pick.time} {SCHEDULING_TZ_LABEL} · {duration} min
                    </p>
                    <p className="text-xs">With {kind === "HR" ? actorName() : pick.interviewerName}</p>
                  </>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">No slot selected yet.</p>
                )}
                <p className="mt-2 flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Link2 className="size-3 shrink-0" />
                  {provider === "Onsite" ? "Onsite · office" : needsLink ? (link.trim() || "Paste the meeting link") : `${provider} link generated on confirm`}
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
