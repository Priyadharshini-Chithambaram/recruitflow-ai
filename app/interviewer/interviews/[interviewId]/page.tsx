"use client";

import { ResumeDownloadButton } from "@/components/resume-download-button";
import { use, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, CheckCircle2, ExternalLink, Loader2, Lock, Play, Star, Video, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, FilterSelect, Initials, MatchScore, Panel, ScorePill, StatusBadge } from "@/components/ui-kit";
import { useInterviewerId, useViewer } from "@/components/session";
import { HostedHrFeedback } from "@/components/hr-interview";
import { feedbackActions, sel, useDb } from "@/lib/mock/store";
import { SKILL_CONFIDENCE_THRESHOLD, simulateCodeEvaluation, validateSkills } from "@/lib/mock/logic";
import type { Recommendation } from "@/lib/mock/types";
import { SCHEDULING_TZ_LABEL } from "@/lib/scheduling";
import { RECOMMENDATIONS, SCORECARD_CRITERIA } from "@/lib/validation/interview";
import { cn } from "@/lib/utils";

const criteria = SCORECARD_CRITERIA;
const recs: readonly Recommendation[] = RECOMMENDATIONS;

export default function InterviewWorkspacePage({ params }: { params: Promise<{ interviewId: string }> }) {
  const { interviewId } = use(params);
  const db = useDb();
  const me = useInterviewerId();
  const viewer = useViewer();
  const iv = db.interviews.find((i) => i.id === interviewId);
  const app = iv ? db.applications.find((a) => a.id === iv.applicationId) : undefined;
  const c = iv ? sel.candidate(db, iv.candidateId) : undefined;
  const job = app ? sel.job(db, app.jobId) : undefined;
  const result = app ? sel.resultFor(db, app.id) : undefined;
  const existing = iv ? sel.feedbackFor(db, iv.id) : undefined;
  const sv = c && job ? validateSkills(c, job, result) : null;

  const [chId, setChId] = useState(db.challenges[0]?.id ?? "");
  const ch = db.challenges.find((x) => x.id === chId);
  const [code, setCode] = useState(ch?.starter ?? "");
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<boolean[] | null>(null);
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [rec, setRec] = useState<Recommendation | "">("");
  const [strengths, setStrengths] = useState("");
  const [weaknesses, setWeaknesses] = useState("");
  const [notes, setNotes] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  // Re-evaluate "has the interview started?" every 30 s so the scorecard opens on time.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  if (!iv) return <EmptyState text="Interview not found." />;
  // HR interviews are hosted by user account (interviewers in the Human Resources department)
  const isHr = iv.kind === "HR";
  if (isHr ? iv.hostUserId !== viewer.id : iv.interviewerId !== me)
    return (
      <EmptyState
        text="This interview is assigned to another interviewer — you can only open your own interviews."
        action={
          <Button asChild variant="outline">
            <Link href="/interviewer/interviews">My interviews</Link>
          </Button>
        }
      />
    );

  const showForm = iv.status !== "Cancelled" && !existing;
  const startsAtMs = iv.startsAt ? Date.parse(iv.startsAt) : NaN;
  const future = Number.isFinite(startsAtMs) ? startsAtMs > now : false;
  const endsAtMs = iv.endsAt ? Date.parse(iv.endsAt) : NaN;
  const joinable = iv.status === "Scheduled" && !!iv.meetingLink && iv.provider !== "Onsite" && (!Number.isFinite(endsAtMs) || endsAtMs > now);

  const run = () => {
    if (!ch) return;
    setRunning(true);
    setResults(null);
    setTimeout(() => {
      setRunning(false);
      setResults(simulateCodeEvaluation(code, ch));
    }, 800);
  };

  const submit = async () => {
    const e: Record<string, string> = {};
    if (criteria.some((s) => !ratings[s])) e.ratings = "Rate all four criteria";
    if (!rec) e.rec = "Choose a recommendation";
    if (strengths.trim().length < 5) e.strengths = "Describe at least one strength";
    if (weaknesses.trim().length < 5) e.weaknesses = "Describe at least one weakness or risk";
    if (notes.trim().length < 20) e.notes = "At least 20 characters of notes";
    setErrors(e);
    if (Object.keys(e).length) return toast.error("Complete the scorecard");
    setSaving(true);
    const r = await feedbackActions.submit(iv.id, { ratings: criteria.map((s) => ({ skill: s, score: ratings[s] ?? 0 })), recommendation: rec as Recommendation, strengths: strengths.trim(), weaknesses: weaknesses.trim(), notes: notes.trim() });
    setSaving(false);
    if (!r.ok) return toast.error(r.error);
    toast.success(r.value.transition === "HR Round" ? "Feedback submitted. The candidate moves to the HR round." : r.value.transition === "On Hold" ? "Feedback submitted. The candidate is on hold for HR review." : "Feedback submitted.");
  };

  return (
    <>
      <Link href="/interviewer/interviews" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> My interviews
      </Link>
      <div className="mb-6 flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-card sm:flex-row sm:items-center">
        <Initials name={c?.name ?? "?"} className="size-12 text-sm" />
        <div className="flex-1">
          <h1 className="text-xl font-semibold tracking-tight">{c?.name}</h1>
          <p className="text-sm text-muted-foreground">
            {iv.round} · {job?.title} · {iv.date} at {iv.time} {SCHEDULING_TZ_LABEL} ({iv.duration}m) · {iv.provider}
          </p>
        </div>
        {joinable && (
          <Button asChild>
            <a href={iv.meetingLink} target="_blank" rel="noopener noreferrer">
              <Video className="size-4" /> Join {iv.provider} <ExternalLink className="size-3.5" />
            </a>
          </Button>
        )}
        <StatusBadge value={iv.status === "Scheduled" ? iv.feedback : iv.status} />
      </div>

      {sv && sv.flagged.length > 0 && (
        <div className="mb-6 flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
          <p>
            <b>Probe these skills:</b> {sv.flagged.join(", ")} — claimed on the resume but assessment confidence is below {SKILL_CONFIDENCE_THRESHOLD}%.
          </p>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_400px]">
        <Tabs defaultValue="profile">
          <TabsList className="mb-4 w-full justify-start overflow-x-auto">
            <TabsTrigger value="profile">Candidate</TabsTrigger>
            <TabsTrigger value="resume">Resume</TabsTrigger>
            <TabsTrigger value="assessment">Assessment</TabsTrigger>
            {/* <TabsTrigger value="code">Coding pad</TabsTrigger> */}
          </TabsList>
          <TabsContent value="profile">
            <Panel>
              {c && (
                <div className="space-y-4 text-sm">
                  <p>
                    <span className="text-muted-foreground">Current role:</span> {c.designation} · {c.experience} yrs · {c.location}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {c.skills.map((s) => (
                      <span key={s} className="rounded-md bg-accent px-2 py-0.5 text-xs text-accent-foreground">
                        {s}
                      </span>
                    ))}
                  </div>
                  <div>
                    <p className="mb-1 text-xs text-muted-foreground">Resume match for {job?.title}</p>
                    <MatchScore value={app?.match ?? 0} />
                  </div>
                  {job && (
                    <p className="text-xs text-muted-foreground">
                      Required skills: <span className="text-foreground">{job.skills.join(", ")}</span>
                    </p>
                  )}
                </div>
              )}
            </Panel>
          </TabsContent>
          <TabsContent value="resume">
            <Panel title={c?.resume.fileStored ? c.resume.fileName ?? "Resume" : "Resume"} action={c ? <ResumeDownloadButton candidateId={c.id} fileStored={c.resume.fileStored} /> : undefined}>
              {c && (
                <div className="space-y-3 text-sm">
                  <p>{c.resume.summary}</p>
                  {c.resume.workHistory.map((w, i) => (
                    <div key={i}>
                      <p className="font-medium">
                        {w.role} · {w.company} <span className="text-muted-foreground">({w.duration})</span>
                      </p>
                      <ul className="list-disc pl-5 text-muted-foreground">
                        {w.highlights.map((h) => (
                          <li key={h}>{h}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  {c.resume.education.map((e, i) => (
                    <p key={i} className="text-xs text-muted-foreground">
                      {e.degree} — {e.institution} ({e.year})
                    </p>
                  ))}
                </div>
              )}
            </Panel>
          </TabsContent>
          <TabsContent value="assessment">
            {result ? (
              <Panel title={`Assessment · ${result.overall}% (${result.passed ? "passed" : "failed"})`}>
                <ul className="space-y-2 text-sm">
                  {result.sections.map((s) => (
                    <li key={s.category} className="flex justify-between">
                      <span>{s.category}</span>
                      <span className="font-mono">{s.score}%</span>
                    </li>
                  ))}
                </ul>
                {sv && (
                  <div className="mt-4 border-t pt-3">
                    <p className="mb-2 text-xs font-semibold text-muted-foreground">Skill confidence</p>
                    <div className="flex flex-wrap gap-2">
                      {sv.rows.map((r) => (
                        <span key={r.skill} className="flex items-center gap-1 text-xs">
                          {r.skill} <ScorePill value={r.confidence} threshold={SKILL_CONFIDENCE_THRESHOLD} />
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </Panel>
            ) : (
              <EmptyState text="No assessment result on file." />
            )}
          </TabsContent>
          <TabsContent value="code">
            <div className="overflow-hidden rounded-xl border bg-navy shadow-card">
              <div className="flex flex-wrap items-center gap-2 border-b border-sidebar-border px-3 py-2">
                <FilterSelect
                  value={chId}
                  onChange={(v) => {
                    setChId(v);
                    setCode(db.challenges.find((x) => x.id === v)?.starter ?? "");
                    setResults(null);
                  }}
                  options={db.challenges.map((x) => ({ value: x.id, label: x.title }))}
                  className="h-8 w-48"
                />
                <span className="font-mono text-xs text-navy-foreground/60">javascript</span>
                <Button size="sm" className="ml-auto" onClick={run} disabled={running}>
                  {running ? <Loader2 className="size-4 animate-spin" /> : <Play className="size-4" />} Run (simulated)
                </Button>
              </div>
              <p className="border-b border-sidebar-border px-4 py-2 text-xs text-navy-foreground/70">{ch?.description}</p>
              <Textarea value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} aria-label="Code editor" className="min-h-80 resize-y rounded-none border-0 bg-transparent font-mono text-sm text-navy-foreground focus-visible:ring-0" />
            </div>
            <Panel title="Simulated output — code is NOT executed" className="mt-4">
              {results ? (
                <ul className="space-y-2">
                  {(ch?.tests ?? []).map((t, i) => (
                    <li key={i} className={cn("flex items-center gap-3 rounded-lg border p-3 font-mono text-xs", results[i] ? "border-success/30 bg-success/5" : "border-destructive/30 bg-destructive/5")}>
                      {results[i] ? <CheckCircle2 className="size-4 text-success" /> : <XCircle className="size-4 text-destructive" />}
                      <span className="flex-1">{t.input}</span>
                      <span className="text-muted-foreground">→ {t.expected}</span>
                    </li>
                  ))}
                  <p className="pt-1 text-sm font-medium">{results.filter(Boolean).length}/{results.length} heuristic checks satisfied (simulated)</p>
                </ul>
              ) : (
                <p className="text-sm text-muted-foreground">Click Run to see the simulated heuristic check.</p>
              )}
            </Panel>
          </TabsContent>
        </Tabs>

        {isHr ? (
          <Panel title="HR interview feedback">
            {iv.status === "Cancelled" ? (
              <p className="text-sm text-muted-foreground">This interview was cancelled{iv.cancelReason ? `: ${iv.cancelReason}` : ""}. No feedback needed.</p>
            ) : (
              <>
                <HostedHrFeedback interview={iv} stage={app?.stage ?? "HR Round"} />
                <p className="mt-3 text-[11px] text-muted-foreground">{iv.responsibleName ? `${iv.responsibleName} makes` : "The responsible HR makes"} the hiring decision after your feedback.</p>
              </>
            )}
          </Panel>
        ) : (
        <Panel
          title="Technical feedback scorecard"
          action={
            existing ? (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Lock className="size-3.5" /> Submitted, can&apos;t be edited
              </span>
            ) : undefined
          }
        >
          {iv.status === "Cancelled" ? (
            <p className="text-sm text-muted-foreground">This interview was cancelled{iv.cancelReason ? `: ${iv.cancelReason}` : ""}. No feedback needed.</p>
          ) : !showForm && existing ? (
            <div className="space-y-3 text-sm">
              <div className="flex items-center gap-2">
                <StatusBadge value={existing.recommendation} />
                <span className="font-mono text-2xl font-semibold">{existing.overall.toFixed(1)} / 5</span>
              </div>
              <ul className="grid grid-cols-2 gap-2 text-xs">
                {existing.ratings.map((r) => (
                  <li key={r.skill} className="rounded bg-muted/50 p-2">
                    {r.skill}: <b>{r.score}/5</b>
                  </li>
                ))}
              </ul>
              <p>
                <b className="text-success">Strengths:</b> {existing.strengths}
              </p>
              <p>
                <b className="text-destructive">Weaknesses:</b> {existing.weaknesses}
              </p>
              <p className="text-muted-foreground">{existing.notes}</p>
              <p className="text-[11px] text-muted-foreground">Submitted {existing.submittedAt}</p>
            </div>
          ) : future ? (
            <p className="text-sm text-muted-foreground">
              The scorecard opens when the interview starts ({iv.date} at {iv.time} {SCHEDULING_TZ_LABEL}).
            </p>
          ) : (
            <div className="space-y-5">
              {criteria.map((s) => (
                <div key={s}>
                  <p className="mb-1.5 text-sm">{s} *</p>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" onClick={() => setRatings({ ...ratings, [s]: n })} aria-label={`${s} ${n}`} className="p-0.5">
                        <Star className={cn("size-6 transition", n <= (ratings[s] ?? 0) ? "fill-warning text-warning" : "text-muted-foreground/30 hover:text-warning/60")} />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              {errors.ratings && <p className="text-xs text-destructive">{errors.ratings}</p>}
              <div>
                <p className="mb-1.5 text-sm">Strengths *</p>
                <Textarea rows={2} value={strengths} onChange={(e) => setStrengths(e.target.value)} />
                {errors.strengths && <p className="mt-1 text-xs text-destructive">{errors.strengths}</p>}
              </div>
              <div>
                <p className="mb-1.5 text-sm">Weaknesses *</p>
                <Textarea rows={2} value={weaknesses} onChange={(e) => setWeaknesses(e.target.value)} />
                {errors.weaknesses && <p className="mt-1 text-xs text-destructive">{errors.weaknesses}</p>}
              </div>
              <div>
                <p className="mb-1.5 text-sm">Notes *</p>
                <Textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Evidence, examples, follow-ups…" />
                {errors.notes && <p className="mt-1 text-xs text-destructive">{errors.notes}</p>}
              </div>
              <div>
                <p className="mb-1.5 text-sm">Recommendation *</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {recs.map((r) => (
                    <button key={r} type="button" onClick={() => setRec(r)} className={cn("rounded-lg border px-2 py-2 text-xs font-medium transition", rec === r ? "border-primary bg-accent text-accent-foreground" : "hover:bg-muted")}>
                      {r}
                    </button>
                  ))}
                </div>
                {errors.rec && <p className="mt-1 text-xs text-destructive">{errors.rec}</p>}
                <p className="mt-1 text-[11px] text-muted-foreground">Hire / Strong Hire moves the candidate to the HR round automatically.</p>
              </div>
              <p className="text-[11px] text-muted-foreground">Feedback can be submitted once and can&apos;t be changed afterwards.</p>
              <Button className="w-full" onClick={submit} disabled={saving}>
                {saving && <Loader2 className="size-4 animate-spin" />} Submit feedback
              </Button>
            </div>
          )}
        </Panel>
        )}
      </div>
    </>
  );
}
