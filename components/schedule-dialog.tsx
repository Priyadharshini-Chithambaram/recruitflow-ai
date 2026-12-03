"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Calendar as CalendarIcon, CalendarClock, CheckCircle2, Copy, ExternalLink, Link2, Loader2, RefreshCw, Settings2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FilterSelect, Initials } from "@/components/ui-kit";
import { Badge } from "@/components/ui/badge";
import { interviewActions, sel, useDb, type InterviewMutation } from "@/lib/mock/store";
import { DEMO_TODAY } from "@/lib/mock/logic";
import type { Interview } from "@/lib/mock/types";
import { api, errorMessage } from "@/lib/api-client";
import {
  DEFAULT_DURATION,
  DURATIONS,
  PLATFORMS,
  SLOT_STEP,
  WORK_END,
  WORK_START,
  fromMin,
  isWorkingDay,
  meetingLinkError,
  nextWorkingDay,
  overlaps,
  toMin,
  type Platform,
} from "@/lib/validation/interview";
import type { findAvailability } from "@/lib/server/services/interviews";
import { MEETING_SETTINGS_HREF, type ProviderReadiness } from "@/lib/validation/meeting-providers";
import { cn } from "@/lib/utils";

type Availability = Awaited<ReturnType<typeof findAvailability>>;
type Pick = { interviewerId: string; date: string; time: string };

const TIMES = Array.from({ length: (WORK_END - WORK_START) / SLOT_STEP }, (_, i) => fromMin(WORK_START + i * SLOT_STEP));
const firstDate = () => (isWorkingDay(DEMO_TODAY) ? DEMO_TODAY : nextWorkingDay(DEMO_TODAY));
const endOf = (time: string, duration: number) => fromMin(toMin(time) + duration);
const fmtDay = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "short", year: "numeric" });

const parseIsoDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const toIsoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function DatePicker({ value, onChange, minDate }: { value: string; onChange: (iso: string) => void; minDate?: string }) {
  const [open, setOpen] = useState(false);
  const selected = value ? parseIsoDate(value) : undefined;
  const min = minDate ? parseIsoDate(minDate) : undefined;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" className="w-full justify-start text-left font-normal">
          <CalendarIcon className="size-4 text-muted-foreground" />
          <span className="truncate">{value ? fmtDay(value) : "Pick a date"}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={selected}
          defaultMonth={selected}
          disabled={min ? { before: min } : undefined}
          onSelect={(d) => {
            if (!d) return;
            onChange(toIsoDate(d));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** Fetches ranking, free slots and the automatic pick from the server whenever the inputs change. */
function useAvailability(q: { applicationId: string; kind: "Technical" | "HR"; date: string; time: string; duration: number; excludeInterviewId?: string } | null, nonce: number) {
  const [data, setData] = useState<Availability | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const key = q ? JSON.stringify(q) : "";
  useEffect(() => {
    if (!q) return;
    const ctl = new AbortController();
    setLoading(true);
    setError(null);
    const t = setTimeout(() => {
      const params = new URLSearchParams({ applicationId: q.applicationId, kind: q.kind, date: q.date, time: q.time, duration: String(q.duration), ...(q.excludeInterviewId && { excludeInterviewId: q.excludeInterviewId }) });
      api<Availability>(`/api/interviews/availability?${params}`, { signal: ctl.signal })
        .then((r) => setData(r))
        .catch((e) => !ctl.signal.aborted && (setData(null), setError(errorMessage(e))))
        .finally(() => !ctl.signal.aborted && setLoading(false));
    }, 250);
    return () => (clearTimeout(t), ctl.abort());
  }, [key, nonce]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, loading };
}

function reportEmails(r: Extract<InterviewMutation, { ok: true }>, verb: string) {
  const failed = [r.emails.candidate.sent ? null : `candidate (${(r.emails.candidate as { error: string }).error})`, r.emails.interviewer.sent ? null : `interviewer (${(r.emails.interviewer as { error: string }).error})`].filter(Boolean);
  if (!failed.length) toast.success(`Interview ${verb} · emails sent to the candidate and ${r.interview.interviewer}`);
  else toast.warning(`Interview ${verb}, but the email to the ${failed.join(" and ")} could not be sent.`);
}

/** Which meeting providers are enabled and connected. Re-read when the window regains focus (HR may have fixed it in another tab). */
function useProviders(active: boolean) {
  const [list, setList] = useState<ProviderReadiness[] | null>(null);
  const [loading, setLoading] = useState(false);
  const reload = () => {
    setLoading(true);
    return api<ProviderReadiness[]>("/api/settings/meeting-providers/status")
      .then(setList)
      .catch(() => setList((l) => l ?? []))
      .finally(() => setLoading(false));
  };
  useEffect(() => {
    if (!active) return;
    reload();
    const onFocus = () => reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  return { list, loading, reload, get: (p: Platform) => list?.find((x) => x.label === p) };
}

const statusText = (r?: ProviderReadiness) => (!r ? "" : r.ready ? "Connected" : !r.configured ? "Not configured" : r.status === "error" ? "Connection error" : r.status === "not_connected" ? "Not connected" : "Disabled");

function ProviderSelect({ value, onChange, providers }: { value: Platform; onChange: (p: Platform) => void; providers: ReturnType<typeof useProviders> }) {
  return (
    <FilterSelect
      value={value}
      onChange={(v) => onChange(v as Platform)}
      options={PLATFORMS.map((p) => {
        const r = providers.get(p);
        return { value: p, label: r ? `${p} · ${statusText(r)}` : p };
      })}
    />
  );
}

/** Case B: the selected provider can't be used yet — explain and link to the settings page. */
function ProviderNotice({ platform, providers }: { platform: Platform; providers: ReturnType<typeof useProviders> }) {
  const r = providers.get(platform);
  if (!providers.list) return <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground"><Loader2 className="size-3 animate-spin" /> Checking {platform}…</p>;
  if (r?.ready) return <p className="flex items-center gap-1.5 text-[11px] text-success"><CheckCircle2 className="size-3.5" /> {platform} is connected. The meeting link is created automatically when you schedule.</p>;
  const shortMsg =
    !r?.configured || r?.status === "not_connected"
      ? `${platform} is not connected — paste a meeting link below or configure it in settings.`
      : r?.status === "error"
        ? `${platform} has a connection error — paste a meeting link below or fix it in settings.`
        : `${platform} is disabled — paste a meeting link below or enable it in settings.`;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/50 bg-warning/5 px-3 py-2 text-xs">
      <p className="flex items-center gap-1.5">
        <AlertTriangle className="size-3.5 shrink-0 text-warning" />
        <span>{shortMsg}</span>
      </p>
      <div className="flex items-center gap-1.5">
        <Button asChild size="sm" variant="outline" className="h-7 px-2 text-xs">
          <Link href={`${MEETING_SETTINGS_HREF}?provider=${r?.id ?? ""}`} target="_blank" rel="noopener">
            <Settings2 className="size-3" /> Settings <ExternalLink className="size-3" />
          </Link>
        </Button>
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => providers.reload()} disabled={providers.loading} title="Check again">
          <RefreshCw className={cn("size-3", providers.loading && "animate-spin")} />
        </Button>
      </div>
    </div>
  );
}

/** Required URL input used when the selected provider isn't connected (manual fallback). */
function ManualLinkField({ platform, value, onChange, error }: { platform: Platform; value: string; onChange: (v: string) => void; error?: string | null }) {
  return (
    <div>
      <Field label="Meeting Link *" error={error ?? undefined}>
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          inputMode="url"
          spellCheck={false}
          placeholder={platform === "Zoom" ? "https://zoom.us/j/1234567890" : platform === "Microsoft Teams" ? "https://teams.microsoft.com/l/meetup-join/…" : "https://meet.google.com/abc-defg-hij"}
          className="font-mono text-xs"
        />
      </Field>
      <p className="mt-1 text-[11px] text-muted-foreground">Paste the {platform} meeting link for the selected slot.</p>
    </div>
  );
}

export const LinkSourceBadge = ({ source }: { source?: Interview["linkSource"] }) =>
  source ? (
    <Badge variant="outline" className={cn("text-[10px]", source === "MANUAL" ? "border-warning/50 text-foreground" : "border-success/40 text-success")}>
      {source === "MANUAL" ? "Manual link" : "Auto-generated"}
    </Badge>
  ) : null;

function MeetingUrl({ url }: { url: string }) {
  return (
    <span className="flex items-center gap-1.5 break-all font-mono text-xs">
      <Link2 className="size-3 shrink-0" />
      <a href={url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
        {url}
      </a>
      <button type="button" title="Copy link" className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted" onClick={() => navigator.clipboard?.writeText(url).then(() => toast.success("Meeting link copied"))}>
        <Copy className="size-3" />
      </button>
    </span>
  );
}

/* ------------------------------------------------------------------------------------------ */

export function ScheduleInterviewDialog({ open, onOpenChange, kind, applicationId }: { open: boolean; onOpenChange: (o: boolean) => void; kind: "Technical" | "HR"; applicationId?: string }) {
  const db = useDb();
  const eligible = useMemo(
    () => db.applications.filter((a) => (kind === "Technical" ? a.stage === "Technical" : a.stage === "HR Round") && !db.interviews.some((i) => i.applicationId === a.id && i.kind === kind && i.status === "Scheduled")),
    [db, kind],
  );
  const [step, setStep] = useState<"details" | "preview" | "done">("details");
  const [appId, setAppId] = useState("");
  const [date, setDate] = useState(firstDate());
  const [time, setTime] = useState("10:00");
  const [duration, setDuration] = useState<number>(DEFAULT_DURATION[kind]);
  const round = `${kind} Interview`;
  const [platform, setPlatform] = useState<Platform>("Google Meet");
  const [platformTouched, setPlatformTouched] = useState(false);
  const [pick, setPick] = useState<Pick | null>(null);
  const [saving, setSaving] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [meetingError, setMeetingError] = useState<string | null>(null);
  const [created, setCreated] = useState<Interview | null>(null);
  const [link, setLink] = useState("");
  const [linkTouched, setLinkTouched] = useState(false);
  const providers = useProviders(open);

  useEffect(() => {
    if (!open) return;
    setStep("details");
    setAppId(applicationId ?? eligible[0]?.id ?? "");
    setDate(firstDate());
    setTime("10:00");
    setDuration(DEFAULT_DURATION[kind]);
    setPlatform("Google Meet");
    setPlatformTouched(false);
    setPick(null);
    setMeetingError(null);
    setCreated(null);
    setLink("");
    setLinkTouched(false);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Default to the first connected provider until HR picks one.
  useEffect(() => {
    const first = providers.list?.find((p) => p.ready);
    if (!platformTouched && first) setPlatform(first.label);
  }, [providers.list, platformTouched]);

  const { data, error, loading } = useAvailability(open && appId ? { applicationId: appId, kind, date, time, duration } : null, nonce);
  // The automatic pick becomes the selection whenever a new result arrives; HR can override it below.
  useEffect(() => {
    setPick(data?.suggestion ? { interviewerId: data.suggestion.interviewerId, date: data.suggestion.date, time: data.suggestion.time } : null);
  }, [data]);

  const app = db.applications.find((a) => a.id === appId);
  const candidateName = data?.candidate.name ?? (app ? sel.candidateName(db, app.candidateId) : "");
  const chosen = pick ? data?.ranked.find((r) => r.id === pick.interviewerId) : undefined;
  const dayHost = pick ? data?.day.hosts.find((h) => h.id === pick.interviewerId) : undefined;
  const providerReady = !!providers.get(platform)?.ready;
  const choosePlatform = (p: Platform) => (setPlatform(p), setPlatformTouched(true), setMeetingError(null));
  // Not connected → manual fallback: a valid pasted link is required instead of API generation.
  const manual = !!providers.list && !providerReady;
  const linkErr = manual ? meetingLinkError(platform, link) : null;
  const meetingOk = providerReady || (manual && !linkErr);
  const canReview = !!app && !!pick && !!chosen && meetingOk && round.trim().length >= 2 && !loading;

  const confirm = async () => {
    if (!app || !pick) return;
    setSaving(true);
    const r = await interviewActions.schedule({
      applicationId: app.id,
      kind,
      interviewerId: kind === "Technical" ? pick.interviewerId : undefined,
      round: round.trim(),
      date: pick.date,
      time: pick.time,
      duration,
      platform,
      meetingLink: manual ? link.trim() : undefined,
      recommendationScore: kind === "Technical" ? chosen?.score : undefined,
    });
    setSaving(false);
    if (!r.ok) {
      if (r.code === "meeting_failed") {
        // Case C: stay on the review step so HR can retry or switch provider.
        setMeetingError(r.error);
        providers.reload();
        return;
      }
      toast.error(r.error);
      if (r.code) providers.reload();
      if (r.code === "meeting_link_required" || r.code === "invalid_meeting_link") setLinkTouched(true);
      // Someone else may have taken the slot: go back and re-check availability.
      setStep("details");
      setNonce((n) => n + 1);
      return;
    }
    reportEmails(r, "scheduled");
    setCreated(r.interview);
    setStep("done");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{step === "done" ? "Interview scheduled" : step === "preview" ? "Review and confirm" : `Schedule ${kind === "HR" ? "HR" : "technical"} interview`}</DialogTitle>
          <DialogDescription>
            {step === "done"
              ? created?.linkSource === "MANUAL"
                ? "The interview was saved with your meeting link and the invitations were sent."
                : `The ${platform} meeting was created and the invitations were sent.`
              : step === "preview"
              ? manual
                ? "Check the details below. Scheduling saves the interview with the meeting link you pasted and emails it to the candidate and the interviewer."
                : `Check the details below. Scheduling creates the ${platform} meeting, saves the interview and then emails the candidate and the interviewer.`
              : kind === "Technical"
                ? "Suitable interviewers are ranked by skill match against the candidate. The best-ranked interviewer who is free is picked automatically (working hours 09:00–18:00, Mon–Fri)."
                : "HR interviews are hosted by you. Your free slots are shown for the chosen day."}
          </DialogDescription>
        </DialogHeader>

        {eligible.length === 0 && !applicationId ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            No candidates are waiting for a{kind === "HR" ? "n HR" : " technical"} interview. Candidates appear here once they reach the {kind === "HR" ? "HR Round" : "Technical"} stage.
          </p>
        ) : step === "done" && created ? (
          <dl className="grid gap-3 rounded-xl border border-success/40 bg-success/5 p-5 text-sm sm:grid-cols-2">
            {[
              ["Candidate", candidateName],
              [kind === "HR" ? "Host" : "Interviewer", created.interviewer],
              ["Interview", created.round],
              ["Date", fmtDay(created.date)],
              ["Start – end", `${created.time} – ${endOf(created.time, created.duration)} IST (${created.duration} min)`],
              ["Meeting provider", created.provider],
              ["Link source", created.linkSource === "MANUAL" ? "Manual link (MANUAL)" : `Auto-generated by ${created.provider} (AUTO_GENERATED)`],
              ["Status", created.status],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Meeting URL</dt>
              <dd>{created.meetingLink ? <MeetingUrl url={created.meetingLink} /> : "—"}</dd>
            </div>
          </dl>
        ) : step === "preview" && pick && chosen ? (
          <div className="space-y-3">
          {meetingError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
              <p className="flex items-start gap-1.5">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {meetingError}
              </p>
              <div className="mt-2 max-w-xs text-foreground">
                <Field label="Meeting provider">
                  <ProviderSelect value={platform} onChange={choosePlatform} providers={providers} />
                </Field>
              </div>
              {!providerReady && (
                <div className="mt-2 space-y-2 text-foreground">
                  <ProviderNotice platform={platform} providers={providers} />
                  {manual && <ManualLinkField platform={platform} value={link} onChange={setLink} error={linkErr} />}
                </div>
              )}
            </div>
          )}
          <dl className="grid gap-3 rounded-xl border bg-muted/30 p-5 text-sm sm:grid-cols-2">
            {[
              ["Candidate", candidateName],
              [kind === "HR" ? "Host" : "Interviewer", chosen.name],
              ["Interview", round.trim()],
              ["Date", fmtDay(pick.date)],
              ["Start – end", `${pick.time} – ${endOf(pick.time, duration)} IST (${duration} min)`],
              ["Meeting provider", platform],
              ["Link source", manual ? "Manual link (MANUAL)" : "Auto-generated (AUTO_GENERATED)"],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-xs text-muted-foreground">{k}</dt>
                <dd className="font-medium">{v}</dd>
              </div>
            ))}
            <div className="sm:col-span-2">
              <dt className="text-xs text-muted-foreground">Meeting URL</dt>
              <dd className="text-xs text-muted-foreground">{manual ? <MeetingUrl url={link.trim()} /> : `Generated by ${platform} when you click Schedule Interview.`}</dd>
            </div>
          </dl>
          </div>
        ) : (
          <div className="grid gap-5 lg:grid-cols-[1fr_280px]">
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
                  <DatePicker value={date} onChange={setDate} minDate={DEMO_TODAY} />
                </Field>
                <Field label="Preferred time">
                  <FilterSelect value={time} onChange={setTime} options={TIMES.map((t) => ({ value: t, label: t }))} />
                </Field>
                <Field label="Duration">
                  <FilterSelect value={String(duration)} onChange={(v) => setDuration(Number(v))} options={DURATIONS.map((v) => ({ value: String(v), label: `${v} min` }))} />
                </Field>
              </div>
              {!isWorkingDay(date) && <p className="text-xs text-warning-foreground">That's a weekend; the search starts from the next working day.</p>}

              {error && (
                <p className="flex items-start gap-1.5 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {error}
                </p>
              )}
              {data && (
                <div className={cn("rounded-lg border p-3 text-xs", data.suggestion ? "border-success/40 bg-success/5" : "border-warning/40 bg-warning/5")}>
                  {data.suggestion ? (
                    <p className="flex items-start gap-1.5">
                      <Sparkles className="mt-0.5 size-3.5 shrink-0 text-primary" />
                      <span>
                        <b>Auto-selected:</b> {data.suggestion.interviewerName} · {fmtDay(data.suggestion.date)} · {data.suggestion.time}–{data.suggestion.end}. <span className="text-muted-foreground">{data.suggestion.note}</span>
                      </span>
                    </p>
                  ) : (
                    <p className="flex items-start gap-1.5">
                      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-warning" /> {data.message}
                    </p>
                  )}
                </div>
              )}

              <div>
                <p className="mb-2 flex items-center gap-1.5 text-sm font-medium">
                  {kind === "Technical" ? "Interviewer" : "Host"} {data && <span className="text-xs font-normal text-muted-foreground">· {fmtDay(data.day.date)}</span>}
                  {loading && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
                </p>
                <ul className="space-y-2">
                  {(data?.ranked ?? []).map((r) => {
                    const host = data?.day.hosts.find((h) => h.id === r.id);
                    const isChosen = pick?.interviewerId === r.id;
                    const canSelect = r.suitable && !!host?.free.length;
                    return (
                      <li
                        key={r.id}
                        onClick={() => canSelect && setPick({ interviewerId: r.id, date: data!.day.date, time: host!.free.includes(pick?.time ?? "") ? pick!.time : host!.free[0] })}
                        className={cn(
                          "rounded-lg border p-3 transition-colors",
                          canSelect && "cursor-pointer hover:border-primary/40",
                          isChosen && "border-primary bg-accent/50",
                          !r.suitable && "opacity-60"
                        )}
                      >
                        <div className="flex items-center gap-3">
                          <Initials name={r.name} />
                          <div className="min-w-0 flex-1">
                            <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                              {r.name}
                              {isChosen && <span className="rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success">Selected</span>}
                              {!r.suitable && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">Not suitable</span>}
                              {r.suitable && host && !host.free.length && <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">Fully booked</span>}
                            </p>
                            {r.title && <p className="text-xs text-muted-foreground">{r.title}</p>}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                  {data && data.ranked.length === 0 && <li className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">No interviewers on the panel yet. Add one on the Interviewers page.</li>}
                </ul>
              </div>

              <Field label="Meeting provider">
                <ProviderSelect value={platform} onChange={choosePlatform} providers={providers} />
              </Field>
              <ProviderNotice platform={platform} providers={providers} />
              {manual && <ManualLinkField platform={platform} value={link} onChange={(v) => (setLink(v), setLinkTouched(true))} error={linkTouched ? linkErr : null} />}
            </div>

            <aside className="space-y-4">
              <div className="rounded-xl border p-4">
                <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <CalendarClock className="size-3.5" /> {pick ? fmtDay(pick.date) : "Availability"}
                </p>
                <p className="text-sm font-medium">{chosen?.name ?? "—"}</p>
                {pick && (
                  <p className="text-xs text-muted-foreground">
                    Selected: {pick.time} – {endOf(pick.time, duration)}
                  </p>
                )}
                <p className="mt-3 text-[11px] font-medium text-muted-foreground">Available slots</p>
                {dayHost?.free.length ? (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {dayHost.free.map((t) => {
                      const on = pick?.time === t && pick.date === data?.day.date;
                      return (
                        <span
                          key={t}
                          className={cn(
                            "rounded-md border px-2 py-0.5 font-mono text-[11px]",
                            on
                              ? "border-primary bg-primary/10 font-semibold text-primary"
                              : "border-success/30 bg-success/5 text-success"
                          )}
                        >
                          {t}
                        </span>
                      );
                    })}
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">Fully booked this day.</p>
                )}
                <p className="mt-3 text-[11px] font-medium text-muted-foreground">Booked that day</p>
                <ul className="mt-1 space-y-1 text-xs">
                  {dayHost?.booked.length ? (
                    dayHost.booked.map((b) => (
                      <li key={b.start} className={cn("rounded border px-2 py-1", pick && overlaps(toMin(pick.time), toMin(pick.time) + duration, toMin(b.start), toMin(b.end)) && "border-destructive/40 bg-destructive/5")}>
                        <span className="font-mono">
                          {b.start}–{b.end}
                        </span>{" "}
                        · {b.candidate}
                      </li>
                    ))
                  ) : (
                    <li className="text-muted-foreground">Nothing booked.</li>
                  )}
                </ul>
                {pick && dayHost?.free.includes(pick.time) && (
                  <p className="mt-3 flex items-center gap-1.5 text-xs text-success">
                    <CheckCircle2 className="size-3.5" /> Slot is free
                  </p>
                )}
              </div>
            </aside>
          </div>
        )}

        <DialogFooter>
          {step === "done" ? (
            <>
              {created?.meetingLink && (
                <Button asChild variant="outline">
                  <a href={created.meetingLink} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="size-4" /> View Meeting
                  </a>
                </Button>
              )}
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </>
          ) : step === "preview" ? (
            <>
              <Button variant="outline" onClick={() => (setStep("details"), setMeetingError(null))} disabled={saving}>
                <ArrowLeft className="size-4" /> Back
              </Button>
              <Button onClick={confirm} disabled={saving || !meetingOk}>
                {saving && <Loader2 className="size-4 animate-spin" />} {saving ? (manual ? "Scheduling…" : `Creating ${platform} meeting…`) : meetingError ? "Retry" : "Schedule Interview"}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button onClick={() => (setLinkTouched(true), canReview ? setStep("preview") : toast.error(linkErr ?? (!meetingOk ? `Checking ${platform}…` : "Pick an available interviewer and slot")))} disabled={!app || !pick || loading || !providers.list}>
                Review
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------------------------------ */

export function RescheduleDialog({ interview, onOpenChange }: { interview: Interview | null; onOpenChange: (o: boolean) => void }) {
  const db = useDb();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("10:00");
  const [duration, setDuration] = useState(60);
  const [platform, setPlatform] = useState<Platform>("Google Meet");
  const [saving, setSaving] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [meetingError, setMeetingError] = useState<string | null>(null);
  const [link, setLink] = useState("");
  const providers = useProviders(!!interview);
  useEffect(() => {
    if (!interview) return;
    setDate(interview.date < DEMO_TODAY || !isWorkingDay(interview.date) ? firstDate() : interview.date);
    setTime(TIMES.includes(interview.time) ? interview.time : "10:00");
    setDuration((DURATIONS as readonly number[]).includes(interview.duration) ? interview.duration : DEFAULT_DURATION[interview.kind]);
    setPlatform((PLATFORMS as readonly string[]).includes(interview.provider) ? (interview.provider as Platform) : "Google Meet");
    setMeetingError(null);
    // A manual link can be kept (or replaced) when the provider is still not connected.
    setLink(interview.linkSource === "MANUAL" ? (interview.meetingLink ?? "") : "");
  }, [interview]);

  const { data, error, loading } = useAvailability(interview && date ? { applicationId: interview.applicationId, kind: interview.kind, date, time, duration, excludeInterviewId: interview.id } : null, nonce);
  if (!interview) return null;
  // Same interviewer, new time: only that interviewer's calendar on the chosen date matters here.
  const host = data && data.requestedDay.date === date ? data.requestedDay.hosts.find((h) => h.id === interview.interviewerId) : undefined;
  const free = host?.free.includes(time) ?? false;
  const providerReady = !!providers.get(platform)?.ready;
  const hasProviderMeeting = !!interview.meetingSource && !["none", "manual"].includes(interview.meetingSource);
  const samePlatform = platform === interview.provider && hasProviderMeeting;
  const manual = !!providers.list && !providerReady;
  const linkErr = manual ? meetingLinkError(platform, link) : null;
  const meetingOk = providerReady || (manual && !linkErr);

  return (
    <Dialog open={!!interview} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Reschedule interview</DialogTitle>
          <DialogDescription>
            {sel.candidateName(db, interview.candidateId)} · {interview.round} with {interview.interviewer} (currently {interview.date} {interview.time}). Both parties are emailed the new time.
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-3 gap-3">
          <Field label="New date">
            <DatePicker value={date} onChange={setDate} minDate={DEMO_TODAY} />
          </Field>
          <Field label="New time">
            <FilterSelect value={time} onChange={setTime} options={TIMES.map((t) => ({ value: t, label: t }))} />
          </Field>
          <Field label="Duration">
            <FilterSelect value={String(duration)} onChange={(v) => setDuration(Number(v))} options={DURATIONS.map((v) => ({ value: String(v), label: `${v} min` }))} />
          </Field>
        </div>
        <div className="rounded-lg border p-3 text-xs">
          <p className="mb-1.5 flex items-center gap-1.5 font-medium">
            {interview.interviewer}&apos;s free slots on {date && fmtDay(date)} {loading && <Loader2 className="size-3 animate-spin" />}
          </p>
          {!isWorkingDay(date) ? (
            <p className="text-warning-foreground">Pick a working day (Mon–Fri).</p>
          ) : error ? (
            <p className="text-destructive">{error}</p>
          ) : host ? (
            host.free.length ? (
              <div className="flex flex-wrap gap-1">
                {host.free.map((t) => (
                  <button key={t} type="button" onClick={() => setTime(t)} className={cn("rounded-md border px-2 py-0.5 font-mono text-[11px]", t === time ? "border-primary bg-ai text-primary-foreground" : "hover:border-primary/40")}>
                    {t}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground">Fully booked this day. Pick another date.</p>
            )
          ) : (
            !loading && <p className="text-muted-foreground">Availability unavailable for this interviewer.</p>
          )}
          {host && !free && host.free.length > 0 && (
            <p className="mt-2 flex items-center gap-1.5 text-destructive">
              <AlertTriangle className="size-3.5" /> {time}–{endOf(time, duration)} overlaps another booking. Pick a free slot.
            </p>
          )}
        </div>
        <Field label="Meeting provider">
          <ProviderSelect value={platform} onChange={(p) => (setPlatform(p), setMeetingError(null))} providers={providers} />
        </Field>
        {providerReady ? (
          <p className="-mt-2 text-[11px] text-muted-foreground">
            {samePlatform ? `The existing ${platform} meeting is moved to the new time; the link is kept unless ${platform} issues a new one.` : `A new ${platform} meeting is created${hasProviderMeeting ? ` and the old ${interview.provider} meeting is removed` : ""}.`}
          </p>
        ) : (
          <>
            <ProviderNotice platform={platform} providers={providers} />
            {manual && <ManualLinkField platform={platform} value={link} onChange={setLink} error={link ? linkErr : null} />}
            {manual && hasProviderMeeting && <p className="text-[11px] text-muted-foreground">The old {interview.provider} meeting is removed once the new time is saved.</p>}
          </>
        )}
        {meetingError && (
          <p className="flex items-start gap-1.5 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {meetingError}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!free || !meetingOk || saving || loading}
            onClick={async () => {
              setSaving(true);
              setMeetingError(null);
              const r = await interviewActions.reschedule(interview.id, { date, time, duration, platform, meetingLink: manual ? link.trim() : undefined });
              setSaving(false);
              if (!r.ok) {
                if (r.code === "meeting_failed") setMeetingError(r.error);
                else toast.error(r.error);
                if (r.code) providers.reload();
                setNonce((n) => n + 1);
                return;
              }
              reportEmails(r, "rescheduled");
              onOpenChange(false);
            }}
          >
            {saving && <Loader2 className="size-4 animate-spin" />} {meetingError ? "Retry" : "Reschedule"}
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
  useEffect(() => setReason(""), [interview]);
  if (!interview) return null;
  return (
    <Dialog open={!!interview} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancel interview?</DialogTitle>
          <DialogDescription>
            {sel.candidateName(db, interview.candidateId)} · {interview.round} on {interview.date} at {interview.time} with {interview.interviewer}. The {interview.provider} meeting is cancelled, the slot is released and both parties are emailed.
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
            disabled={reason.trim().length < 5 || saving}
            onClick={async () => {
              setSaving(true);
              const r = await interviewActions.cancel(interview.id, reason.trim());
              setSaving(false);
              if (!r.ok) return toast.error(r.error);
              reportEmails(r, "cancelled");
              if (r.meeting && !r.meeting.cancelled) toast.warning(`The interview is cancelled, but the ${interview.provider} meeting could not be removed: ${r.meeting.error}`);
              onOpenChange(false);
            }}
          >
            {saving && <Loader2 className="size-4 animate-spin" />} Cancel interview
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
