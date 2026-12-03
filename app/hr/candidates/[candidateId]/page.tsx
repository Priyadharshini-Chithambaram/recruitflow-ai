"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  Briefcase,
  CalendarPlus,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Gavel,
  Mail,
  MapPin,
  MoreHorizontal,
  Pencil,
  Phone,
  PlayCircle,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ConfirmDialog, EmptyState, Field, FilterSelect, Initials, Panel, ScorePill, SimBadge, StatusBadge } from "@/components/ui-kit";
import { SkillPicker } from "@/components/skill-picker";
import { ResumeDownloadButton, ResumeReplaceButton, ResumeViewButton } from "@/components/resume-download-button";
import { CandidatePhoto } from "@/components/candidate-photo";
import { CancelInterviewDialog, LinkSourceBadge, RescheduleDialog, ScheduleInterviewDialog } from "@/components/schedule-dialog";
import { applicationActions, assessmentActions, candidateActions, sel, useDb, type InviteResult } from "@/lib/mock/store";
import { MANUAL_TARGETS, MIN_REASON } from "@/lib/validation/candidate";
import { REISSUE_LIMIT } from "@/lib/validation/portal";
import { ASSESSMENT_PASS, SCREENING_THRESHOLD, SKILL_CONFIDENCE_THRESHOLD, allStages, pipelineStages, relTime, validateSkills } from "@/lib/mock/logic";
import type { Interview, Stage } from "@/lib/mock/types";
import { cn } from "@/lib/utils";
import { inviteDisplay } from "@/lib/invite-status";

/** Stages after the final round: only then can the candidate be assigned to another job. */
const FINAL_STAGES: Stage[] = ["Offer", "Hired", "Rejected"];
/** Pipeline order for the manual override; it offers only the stage after the current one. */
const MANUAL_ORDER: Stage[] = ["Applied", "Screening", "Assessment", "Technical", "HR Round"];

export default function CandidateProfilePage({ params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = use(params);
  const db = useDb();
  const router = useRouter();
  const search = useSearchParams();
  const c = sel.candidate(db, candidateId);
  const apps = useMemo(() => sel.appsForCandidate(db, candidateId), [db, candidateId]);
  const [appId, setAppId] = useState<string>("");
  const [editOpen, setEditOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const [schedule, setSchedule] = useState<"Technical" | "HR" | null>(null);
  const [resched, setResched] = useState<Interview | null>(null);
  const [cancel, setCancel] = useState<Interview | null>(null);
  const [override, setOverride] = useState<Stage | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [moveReason, setMoveReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [asmChoice, setAsmChoice] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteDuration, setInviteDuration] = useState("");
  const [inviteReplace, setInviteReplace] = useState(false);
  const [issued, setIssued] = useState<InviteResult | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  const [reissueKind, setReissueKind] = useState<"resend" | "reset" | null>(null);

  useEffect(() => {
    if (!apps.length) return;
    if (!apps.some((a) => a.id === appId)) {
      const fromUrl = search.get("app");
      setAppId(apps.find((a) => a.id === fromUrl)?.id ?? apps.find((a) => a.jobId === c?.jobId)?.id ?? apps[0]?.id ?? "");
    }
  }, [apps, appId, search, c?.jobId]);

  if (!c)
    return (
      <EmptyState
        text="Candidate not found — they may have been deleted."
        action={
          <Button asChild variant="outline">
            <Link href="/hr/candidates">Back to candidates</Link>
          </Button>
        }
      />
    );

  const app = apps.find((a) => a.id === appId) ?? apps[0];
  const job = app ? sel.job(db, app.jobId) : undefined;
  const screenNow = async () => {
    if (!app) return;
    setBusy(true);
    const r = await applicationActions.runScreening(app.id);
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    const ai = r.value.autoInvite;
    const head = `Resume match ${r.value.screening.score}% → ${r.value.application.stage}.`;
    if (ai?.outcome === "Invited" && ai.delivery === "Sent") toast.success(`${head} Assessment invitation emailed to ${c?.email}.`);
    else if (ai?.outcome === "Invited") toast.warning(`${head} Invitation created, but the email failed: ${ai.deliveryError ?? "unknown error"} You can retry it from this page.`);
    else if (ai?.outcome === "Not invited") toast.warning(`${head} No invitation was sent: ${ai.reason}`);
    else toast.success(head);
  };
  const result = app ? sel.resultFor(db, app.id) : undefined;
  const asm = result ? db.assessments.find((a) => a.id === result.assessmentId) : undefined;
  const invitations = app ? sel.invitationsFor(db, app.id) : [];
  const openInvite = invitations.find((i) => ["Pending", "Sent", "Started"].includes(i.status));
  const invState = app ? inviteDisplay(app, invitations) : null;
  const interviews = app ? sel.interviewsFor(db, app.id).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)) : [];
  const techIv = interviews.filter((i) => i.kind === "Technical");
  const hrIv = interviews.filter((i) => i.kind === "HR");
  const scheduledTech = techIv.find((i) => i.status === "Scheduled");
  const scheduledHr = hrIv.find((i) => i.status === "Scheduled");
  const techFeedback = techIv.map((i) => sel.feedbackFor(db, i.id)).filter(Boolean);
  const jobAssessments = job ? db.assessments.filter((a) => a.jobId === job.id && a.status === "Active") : [];
  const sv = job ? validateSkills(c, job, result) : null;
  const offer = app ? db.offers.find((o) => o.applicationId === app.id) : undefined;
  const idx = app ? pipelineStages.indexOf(app.stage) : -1;
  const timeline = app ? [...app.history].reverse() : [];
  const inviteTarget = asmChoice || jobAssessments[0]?.id;
  // A new job can be assigned only once every application is past the final round (or there are none).
  const canAssign = apps.every((a) => FINAL_STAGES.includes(a.stage));
  // The override menu offers only the stage right after the current one (Offer/Hired go through their own flows).
  // Rejected / Offer / Hired aren't in the order, so they get no override (indexOf -1 must not mean "Applied").
  const stagePos = app ? MANUAL_ORDER.indexOf(app.stage) : -1;
  const nextManual = stagePos >= 0 ? MANUAL_TARGETS.find((s) => s === MANUAL_ORDER[stagePos + 1]) : undefined;
  // Resend invite / Reset assessment: a NEW assessment (questions + coding) with a new link, max 2 each.
  // Hidden once the candidate has passed, or at Offer/Hired. The server enforces the same rules.
  const latestInv = [...invitations].sort((x, y) => y.sentAt.localeCompare(x.sentAt))[0];
  const passedAny = app ? db.results.some((r) => r.applicationId === app.id && r.passed) : false;
  const reissueOpen = !!app && !passedAny && app.stage !== "Offer" && app.stage !== "Hired" && latestInv?.status !== "Started";
  const resendsLeft = REISSUE_LIMIT - (app?.inviteResends ?? 0);
  const resetsLeft = REISSUE_LIMIT - (app?.assessmentResets ?? 0);
  const canResend = reissueOpen && resendsLeft > 0 && latestInv?.status !== "Completed" && (!!latestInv || app?.stage === "Assessment");
  const canReset = reissueOpen && resetsLeft > 0 && latestInv?.status === "Completed";
  const doReissue = async (kind: "resend" | "reset") => {
    if (!app) return;
    setBusy(true);
    const r = await assessmentActions.reissue(app.id, kind);
    setBusy(false);
    setReissueKind(null);
    if (!r.ok) return toast.error(r.error);
    const what = kind === "resend" ? "New assessment sent" : "Assessment reset — new assessment sent";
    if (r.value.delivery.sent) toast.success(`${what} to ${c?.email} (${r.value.used}/${r.value.limit} used). Link valid 24 hours.`);
    else toast.warning(`${what}, but the email failed: ${r.value.delivery.error}`);
  };
  const openInviteDialog = (replace = false) => {
    if (!inviteTarget) return toast.error("No active assessment for this job — create one first.");
    setInviteReplace(replace);
    setInviteDuration(String(db.assessments.find((a) => a.id === inviteTarget)?.duration ?? ""));
    setInviteOpen(true);
  };
  const announce = (r: InviteResult, verb: string) => {
    setIssued(r);
    if (r.delivery.sent) toast.success(`Invitation ${verb} and emailed to ${c?.email}.`);
    else toast.warning(`Invitation ${verb}, but the email was not sent: ${r.delivery.error} Copy the link to share it.`);
  };
  const sendInvite = async () => {
    if (!app || !inviteTarget) return;
    const duration = Number(inviteDuration);
    if (!Number.isInteger(duration) || duration < 10 || duration > 180) return toast.error("Duration must be 10–180 minutes.");
    setBusy(true);
    const r = await assessmentActions.invite(app.id, inviteTarget, { durationMin: duration, replace: inviteReplace });
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    setInviteOpen(false);
    announce(r.value, inviteReplace ? "replaced" : "created");
  };
  const retryEmail = async (id: string) => {
    setBusy(true);
    const r = await assessmentActions.retryInvitationEmail(id);
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    if (r.value.delivery.sent) toast.success(`Invitation email delivered to ${c?.email} (same link).`);
    else toast.error(`The email still failed: ${r.value.delivery.error}`);
  };

  /* --------------------------- next action panel --------------------------- */
  const NextAction = () => {
    if (!app || !job) return null;
    const box = (tone: string, title: string, body: React.ReactNode, actions?: React.ReactNode) => (
      <div className={cn("rounded-xl border p-4", tone)}>
        <p className="text-sm font-semibold">{title}</p>
        <div className="mt-1 text-sm text-muted-foreground">{body}</div>
        {actions && <div className="mt-3 flex flex-wrap gap-2">{actions}</div>}
      </div>
    );
    if (app.stage === "Applied")
      return box(
        "border-info/30 bg-info/5",
        "Next: resume screening",
        `Resume screening hasn't run yet, so no score has been recorded. Run it to score the resume against ${job.title} (≥ ${SCREENING_THRESHOLD}% → assessment, below → rejected), or move the application manually with a reason.`,
        <>
          <Button size="sm" onClick={() => setOverride("Assessment")}>
            <Check className="size-4" /> Move to assessment…
          </Button>
          <Button size="sm" variant="outline" onClick={() => setRejectOpen(true)}>
            <X className="size-4" /> Reject…
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={screenNow}>
            <Sparkles className="size-4" /> {busy ? "Screening…" : "Run resume screening"}
          </Button>
        </>
      );
    if (app.stage === "Assessment") {
      if (openInvite) {
        const started = openInvite.status === "Started";
        const failed = openInvite.delivery === "Failed";
        return box(
          failed ? "border-destructive/30 bg-destructive/5" : "border-warning/40 bg-warning/5",
          started ? "Assessment in progress" : failed ? "Invitation email not delivered" : "Assessment invitation sent",
          <div className="space-y-1.5" data-testid="invite-delivery">
            <p>
              {started && openInvite.deadlineAt
                ? `Started by the candidate · time runs out ${openInvite.deadlineAt}`
                : failed
                  ? `Created ${openInvite.sentAt}`
                  : `Sent ${openInvite.lastSentAt ?? openInvite.sentAt}`}
            </p>
            {failed && openInvite.deliveryError && (
              <p className="text-xs text-destructive" data-testid="invite-delivery-error">
                {openInvite.deliveryError}
              </p>
            )}
          </div>,
          <>
            {!started && openInvite.canRetrySameLink && openInvite.delivery === "Failed" && (
              <Button size="sm" disabled={busy} onClick={() => retryEmail(openInvite.id)}>
                <Send className="size-4" /> Retry email
              </Button>
            )}
            {!started && canResend && (
              <Button size="sm" variant="outline" disabled={busy || openInvite.delivery === "Sending"} onClick={() => setReissueKind("resend")}>
                <Send className="size-4" /> Resend ({resendsLeft} left)
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setRevokeTarget(openInvite.id)}>
              Revoke
            </Button>
          </>
        );
      }
      return box(
        "border-success/30 bg-success/5",
        `Eligible for assessment (${app.match}% ≥ ${SCREENING_THRESHOLD}%)`,
        jobAssessments.length ? (
          <div className="space-y-2">
            {app.autoInvite?.outcome === "Not invited" && (
              <p className="rounded-md border border-warning/40 bg-warning/10 px-2 py-1 text-xs text-foreground" data-testid="auto-invite-reason">
                No automatic invitation was sent: {app.autoInvite.reason}
              </p>
            )}
            <p>Send the {jobAssessments[0]?.questionCount}-question assessment generated for this job.</p>
            {jobAssessments.length > 1 && (
              <div data-testid="invite-assessment-picker">
                <FilterSelect value={asmChoice || jobAssessments[0]?.id || ""} onChange={setAsmChoice} options={jobAssessments.map((a) => ({ value: a.id, label: a.name }))} className="max-w-sm" />
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {app.autoInvite?.outcome === "Not invited" && (
              <p className="rounded-md border border-warning/40 bg-warning/10 px-2 py-1 text-xs text-foreground" data-testid="auto-invite-reason">
                No automatic invitation was sent: {app.autoInvite.reason}
              </p>
            )}
            <p>No active assessment exists for {job.title} yet.</p>
          </div>
        ),
        jobAssessments.length ? (
          <Button size="sm" onClick={() => openInviteDialog()}>
            <Send className="size-4" /> Send assessment invite
          </Button>
        ) : (
          <Button size="sm" asChild>
            <Link href={`/hr/jobs/${job.id}`}>Create assessment for this job</Link>
          </Button>
        )
      );
    }
    if (app.stage === "Technical") {
      if (scheduledTech)
        return box(
          "border-info/30 bg-info/5",
          `${scheduledTech.round} scheduled`,
          `${scheduledTech.date} at ${scheduledTech.time} with ${scheduledTech.interviewer} (${scheduledTech.provider}). Feedback is submitted by the interviewer in their portal.`,
          <>
            <Button size="sm" variant="outline" onClick={() => setResched(scheduledTech)}>
              Reschedule
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setCancel(scheduledTech)}>
              Cancel
            </Button>
          </>
        );
      if (app.status === "On Hold")
        return box(
          "border-warning/40 bg-warning/5",
          "Technical feedback was negative",
          "Review the scorecard and decide whether to reject or schedule another round.",
          <>
            <Button size="sm" variant="outline" onClick={() => setSchedule("Technical")}>
              Schedule another round
            </Button>
            <Button size="sm" variant="destructive" onClick={() => setRejectOpen(true)}>
              Reject
            </Button>
          </>
        );
      return box(
        "border-success/30 bg-success/5",
        `Assessment passed (${result?.overall ?? "—"}%) — schedule the technical interview`,
        "Suitable interviewers are ranked by skill match and the best free one is picked automatically.",
        <Button size="sm" onClick={() => setSchedule("Technical")}>
          <CalendarPlus className="size-4" /> Schedule technical interview
        </Button>
      );
    }
    if (app.stage === "HR Round")
      return box(
        "border-info/30 bg-info/5",
        app.hrEvaluation ? "HR interview recorded — record the final decision" : scheduledHr ? `HR interview on ${scheduledHr.date} ${scheduledHr.time}` : "Technical interview positive — schedule the HR interview",
        app.hrEvaluation ? `Communication ${app.hrEvaluation.communication}/5 · Experience ${app.hrEvaluation.experience}/5 · Expected ${app.hrEvaluation.expectedCtc}` : "Record communication, experience, joining availability and compensation in the HR interview form.",
        <>
          {!scheduledHr && !app.hrEvaluation && (
            <Button size="sm" variant="outline" onClick={() => setSchedule("HR")}>
              <CalendarPlus className="size-4" /> Schedule HR interview
            </Button>
          )}
          <Button size="sm" asChild>
            <Link href={`/hr/decisions?app=${app.id}`}>
              <Gavel className="size-4" /> {app.hrEvaluation ? "Record final decision" : "Open HR interview form"}
            </Link>
          </Button>
        </>
      );
    if (app.stage === "Offer")
      return box("border-success/30 bg-success/5", "Selected — offer stage", offer ? `Offer ${offer.status.toLowerCase()} · ${offer.ctc}` : "No offer drafted yet.", <Button size="sm" asChild><Link href="/hr/offers">Manage offers</Link></Button>);
    if (app.stage === "Hired") return box("border-success/30 bg-success/5", "Hired 🎉", `Joining ${offer?.joining ?? "TBD"}.`);
    return box("border-destructive/30 bg-destructive/5", "Rejected", app.rejectionReason ?? "No reason recorded.");
  };

  return (
    <>
      <Link href="/hr/candidates" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Candidates
      </Link>

      {!c.verifiedByHr && (
        <div className="mb-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 p-4 text-xs sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <ShieldAlert className="size-5 shrink-0 text-warning" />
            <div>
              <p className="font-semibold text-foreground">Unverified AI extraction (bulk upload)</p>
              <p className="mt-0.5 text-muted-foreground">Details were parsed by the simulated extractor and haven&apos;t been confirmed by HR.</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil className="size-4" /> Review & edit
            </Button>
            <Button size="sm" onClick={() => candidateActions.verify(c.id).then((r) => (r.ok ? toast.success("Extraction verified") : toast.error(r.error)))}>
              <ShieldCheck className="size-4" /> Mark verified
            </Button>
          </div>
        </div>
      )}

      <div className="mb-6 rounded-xl border bg-card p-5 shadow-card">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center">
          <CandidatePhoto candidateId={c.id} name={c.name} capturedAt={c.photoCapturedAt} className="size-14 text-base" />
          <div className="flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{c.name}</h1>
              <StatusBadge value={c.status} />
              {sv && sv.flagged.length > 0 && <StatusBadge value="Flagged" />}
              <span className="font-mono text-xs text-muted-foreground">{c.id}</span>
            </div>
            <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <Mail className="size-3.5" />
                {c.email}
              </span>
              <span className="inline-flex items-center gap-1">
                <Phone className="size-3.5" />
                {c.phone || "—"}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="size-3.5" />
                {c.location || "—"}
              </span>
              <span className="inline-flex items-center gap-1">
                <Briefcase className="size-3.5" />
                {c.designation || "—"} · {c.experience} yrs
              </span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ResumeViewButton candidateId={c.id} fileStored={c.resume.fileStored} size="default" />
            {canAssign && (
              <Button variant="outline" onClick={() => setAssignOpen(true)}>
                <Plus className="size-4" /> Assign to job
              </Button>
            )}
            <Button variant="outline" onClick={() => setEditOpen(true)}>
              <Pencil className="size-4" /> Edit
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" aria-label="More actions">
                  <MoreHorizontal className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {nextManual && (
                  <>
                    <DropdownMenuLabel className="text-xs text-muted-foreground">Manual stage override</DropdownMenuLabel>
                    <DropdownMenuItem onClick={() => setOverride(nextManual)}>Move to {nextManual}</DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                {(canResend || canReset) && (
                  <>
                    <DropdownMenuLabel className="text-xs text-muted-foreground">Assessment</DropdownMenuLabel>
                    {canResend && (
                      <DropdownMenuItem onClick={() => setReissueKind("resend")}>
                        <Send className="size-4" /> Resend invite <span className="ml-auto text-[11px] text-muted-foreground">{resendsLeft} left</span>
                      </DropdownMenuItem>
                    )}
                    {canReset && (
                      <DropdownMenuItem onClick={() => setReissueKind("reset")}>
                        <RotateCcw className="size-4" /> Reset assessment <span className="ml-auto text-[11px] text-muted-foreground">{resetsLeft} left</span>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                  </>
                )}
                <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDelOpen(true)}>
                  <Trash2 className="size-4" /> Delete candidate
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {apps.length > 0 && (
          <div className="mt-5 border-t pt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Applications ({apps.length})</p>
            <div className="flex flex-wrap gap-2">
              {apps.map((a) => (
                <button
                  key={a.id}
                  onClick={() => setAppId(a.id)}
                  className={cn("rounded-lg border px-3 py-2 text-left text-xs transition", a.id === app?.id ? "border-primary bg-accent/60" : "hover:border-primary/40")}
                >
                  <p className="font-medium text-foreground">{sel.jobTitle(db, a.jobId)}</p>
                  <p className="text-muted-foreground">
                    {a.stage} · {a.screening ? `${a.match}% match` : "not screened"} · {a.appliedAt}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {app && (
          <div className="mt-4">
            <div className="flex flex-wrap items-center gap-1">
              {pipelineStages.map((s, i) => (
                <div key={s} className="flex items-center">
                  <span
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-medium",
                      s === app.stage ? "bg-ai text-primary-foreground shadow-glow" : i < idx || (app.stage === "Rejected" && app.history.some((h) => h.stage === s)) ? "bg-success/10 text-success" : "bg-muted text-muted-foreground"
                    )}
                  >
                    {s}
                  </span>
                  {i < pipelineStages.length - 1 && <span className="mx-1 text-muted-foreground/40">›</span>}
                </div>
              ))}
              {app.stage === "Rejected" && <span className="ml-2 rounded-full bg-destructive/10 px-3 py-1 text-xs font-medium text-destructive">Rejected</span>}
            </div>
          </div>
        )}
      </div>

      {app ? (
        <>
          <div className="mb-6">
            <NextAction />
          </div>

          <Tabs defaultValue="screening">
            <TabsList className="mb-4 w-full justify-start overflow-x-auto">
              <TabsTrigger value="screening">Screening</TabsTrigger>
              <TabsTrigger value="resume">Resume</TabsTrigger>
              <TabsTrigger value="assessment">Assessment</TabsTrigger>
              <TabsTrigger value="skills">Skill validation</TabsTrigger>
              <TabsTrigger value="interviews">Interviews ({interviews.length})</TabsTrigger>
              <TabsTrigger value="decision">HR & decision</TabsTrigger>
              <TabsTrigger value="timeline">Timeline</TabsTrigger>
              <TabsTrigger value="notes">Notes ({c.notes.length})</TabsTrigger>
            </TabsList>

            {/* ------------------------------ Screening ------------------------------ */}
            <TabsContent value="screening">
              {app.screening ? (
                <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
                  <Panel title="Resume match" action={<SimBadge label="AI simulated" />}>
                    <div className="flex items-center gap-4">
                      <div className={cn("grid size-20 place-items-center rounded-2xl font-mono text-2xl font-semibold", app.screening.decision === "Eligible" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive")}>
                        {app.screening.score}%
                      </div>
                      <div>
                        <StatusBadge value={app.screening.decision} />
                        <p className="mt-1 text-xs text-muted-foreground">Threshold {app.screening.threshold}% · screened {app.screening.screenedAt}</p>
                      </div>
                    </div>
                    <dl className="mt-4 space-y-2 text-sm">
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Required skills</dt>
                        <dd className="font-mono">
                          {app.screening.matchedSkills.length}/{app.screening.matchedSkills.length + app.screening.missingSkills.length}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Experience fit</dt>
                        <dd className="font-mono">{app.screening.experienceScore}%</dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-muted-foreground">Education fit</dt>
                        <dd className="font-mono">{app.screening.educationScore}%</dd>
                      </div>
                    </dl>
                    {invState && app.stage !== "Rejected" && (
                      <div className="mt-4 rounded-lg border p-3 text-sm" data-testid="invite-status">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-muted-foreground">Assessment invitation</span>
                          <StatusBadge value={invState.label} />
                        </div>
                        {invState.invitation && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Created {invState.invitation.sentAt}
                            {invState.invitation.auto ? " (automatic)" : ""} · {invState.invitation.sendCount ?? 0} email attempt{invState.invitation.sendCount === 1 ? "" : "s"}
                            {invState.invitation.lastSentAt ? ` · delivered ${invState.invitation.lastSentAt}` : ""}
                          </p>
                        )}
                        {invState.reason && <p className="mt-1 text-xs">{invState.reason}</p>}
                      </div>
                    )}
                    <p className="mt-4 text-[11px] text-muted-foreground">Re-screening becomes available when AI resume matching is enabled.</p>
                  </Panel>
                  <div className="space-y-6">
                    <Panel title="Skills comparison">
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div>
                          <p className="mb-1.5 text-xs font-semibold text-success">Matched ({app.screening.matchedSkills.length})</p>
                          <div className="flex flex-wrap gap-1">
                            {app.screening.matchedSkills.map((s) => (
                              <span key={s} className="rounded border border-success/30 bg-success/10 px-1.5 py-0.5 text-xs text-success">
                                ✓ {s}
                              </span>
                            ))}
                            {!app.screening.matchedSkills.length && <span className="text-xs text-muted-foreground">None</span>}
                          </div>
                        </div>
                        <div>
                          <p className="mb-1.5 text-xs font-semibold text-destructive">Missing ({app.screening.missingSkills.length})</p>
                          <div className="flex flex-wrap gap-1">
                            {app.screening.missingSkills.map((s) => (
                              <span key={s} className="rounded border border-destructive/30 bg-destructive/10 px-1.5 py-0.5 text-xs text-destructive">
                                ✕ {s}
                              </span>
                            ))}
                            {!app.screening.missingSkills.length && <span className="text-xs text-muted-foreground">None</span>}
                          </div>
                        </div>
                      </div>
                      <div className="mt-4 grid gap-3 border-t pt-4 text-sm sm:grid-cols-2">
                        <div>
                          <p className="text-xs font-semibold text-muted-foreground">Experience</p>
                          <p>{app.screening.experienceNote}</p>
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-muted-foreground">Education</p>
                          <p>{app.screening.educationNote}</p>
                        </div>
                      </div>
                    </Panel>
                    <Panel title="Supporting evidence from resume">
                      <ul className="space-y-2 text-sm">
                        {app.screening.evidence.map((e) => (
                          <li key={e.requirement} className="rounded-lg border p-2.5">
                            <p className="text-xs font-semibold">{e.requirement}</p>
                            <p className="italic text-muted-foreground">“{e.snippet}”</p>
                            <p className="text-[11px] text-muted-foreground">{e.source}</p>
                          </li>
                        ))}
                        {!app.screening.evidence.length && <p className="text-muted-foreground">No evidence found for required skills.</p>}
                      </ul>
                      {app.screening.concerns.length > 0 && (
                        <div className="mt-3 rounded-lg bg-warning/10 p-3 text-xs">
                          {app.screening.concerns.map((x) => (
                            <p key={x}>• {x}</p>
                          ))}
                        </div>
                      )}
                    </Panel>
                  </div>
                </div>
              ) : (
                <EmptyState
                  text="This application hasn't been screened yet, so no score is shown."
                  action={
                    app.stage === "Applied" || app.stage === "Screening" ? (
                      <Button size="sm" variant="outline" disabled={busy} onClick={screenNow}>
                        <Sparkles className="size-4" /> {busy ? "Screening…" : "Run resume screening"}
                      </Button>
                    ) : undefined
                  }
                />
              )}
            </TabsContent>

            {/* ------------------------------ Resume ------------------------------ */}
            <TabsContent value="resume">
              <Panel
                title="Resume preview"
                action={
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    <FileText className="size-3.5" /> {c.resume.fileStored ? c.resume.fileName ?? "Original file" : "No original file stored"}
                    <ResumeViewButton candidateId={c.id} fileStored={c.resume.fileStored} />
                    <ResumeDownloadButton candidateId={c.id} fileStored={c.resume.fileStored} />
                    <ResumeReplaceButton candidateId={c.id} fileStored={c.resume.fileStored} />
                  </span>
                }
              >
                <div className="mx-auto max-w-3xl rounded-lg border bg-white p-8 text-sm text-neutral-800 shadow-sm dark:bg-neutral-950 dark:text-neutral-200">
                  <p className="text-xl font-semibold">{c.name}</p>
                  <p className="text-xs text-neutral-500">
                    {c.email} · {c.phone} · {c.location} {c.linkedin ? `· ${c.linkedin}` : ""}
                  </p>
                  <p className="mt-4 text-xs font-bold uppercase tracking-wider text-neutral-500">Summary</p>
                  <p className="mt-1">{c.resume.summary || `${c.designation} with ${c.experience} years of experience.`}</p>
                  <p className="mt-4 text-xs font-bold uppercase tracking-wider text-neutral-500">Skills</p>
                  <p className="mt-1">{c.skills.join(" • ")}</p>
                  <p className="mt-4 text-xs font-bold uppercase tracking-wider text-neutral-500">Experience</p>
                  {c.resume.workHistory.length ? (
                    c.resume.workHistory.map((w, i) => (
                      <div key={i} className="mt-2">
                        <p className="font-semibold">
                          {w.role} · {w.company} <span className="font-normal text-neutral-500">({w.duration})</span>
                        </p>
                        <ul className="list-disc pl-5 text-neutral-600 dark:text-neutral-400">
                          {w.highlights.map((h) => (
                            <li key={h}>{h}</li>
                          ))}
                        </ul>
                      </div>
                    ))
                  ) : (
                    <p className="mt-1 text-neutral-500">No work history captured.</p>
                  )}
                  <p className="mt-4 text-xs font-bold uppercase tracking-wider text-neutral-500">Education</p>
                  {c.resume.education.length ? (
                    c.resume.education.map((e, i) => (
                      <p key={i} className="mt-1">
                        {e.degree} — {e.institution} ({e.year})
                      </p>
                    ))
                  ) : (
                    <p className="mt-1 text-neutral-500">No education captured.</p>
                  )}
                </div>
              </Panel>
            </TabsContent>

            {/* ------------------------------ Assessment ------------------------------ */}
            <TabsContent value="assessment">
              {result ? (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <div className="rounded-xl border bg-card p-4">
                      <p className="text-xs text-muted-foreground">Overall score</p>
                      <p className="mt-2 flex items-center gap-2 font-mono text-2xl font-semibold">
                        {result.overall}% <StatusBadge value={result.passed ? "Passed" : "Failed"} />
                      </p>
                      <p className="text-xs text-muted-foreground">Pass mark {result.passScore}%</p>
                    </div>
                    <div className="rounded-xl border bg-card p-4">
                      <p className="text-xs text-muted-foreground">Objective questions</p>
                      <p className="mt-2 font-mono text-2xl font-semibold">{result.objectiveScore}%</p>
                    </div>
                    <div className="rounded-xl border bg-card p-4">
                      <p className="flex items-center gap-1 text-xs text-muted-foreground">
                        Coding <SimBadge />
                      </p>
                      <p className="mt-2 font-mono text-2xl font-semibold">{result.codingScore === null ? "n/a" : `${result.codingScore}%`}</p>
                    </div>
                    <div className="rounded-xl border bg-card p-4">
                      <p className="text-xs text-muted-foreground">Completed</p>
                      <p className="mt-2 text-sm font-medium">{result.submittedAt}</p>
                      <p className="text-xs text-muted-foreground">{result.timeTakenMin} min · {asm?.name}</p>
                    </div>
                  </div>
                  <Panel title="Section-wise results">
                    <ul className="space-y-3">
                      {result.sections.map((s) => (
                        <li key={s.category}>
                          <div className="mb-1 flex justify-between text-sm">
                            <span>{s.category}</span>
                            <span className="font-mono text-xs text-muted-foreground">
                              {s.category === "Coding" ? `${s.total} challenge(s)` : `${s.correct}/${s.total} correct`} · {s.score}%
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-muted">
                            <div className={cn("h-full rounded-full", s.score >= ASSESSMENT_PASS ? "bg-ai" : "bg-warning")} style={{ width: `${s.score}%` }} />
                          </div>
                        </li>
                      ))}
                    </ul>
                    {result.seeded && <p className="mt-3 text-xs text-muted-foreground">Sample result — per-question answers are not available for seeded records.</p>}
                  </Panel>
                  {!result.seeded && Object.keys(result.codingTests).length > 0 && (
                    <Panel title="Coding submissions (simulated evaluation — code was not executed)">
                      {Object.entries(result.codingTests).map(([cid, tests]) => {
                        const ch = db.challenges.find((x) => x.id === cid);
                        return (
                          <div key={cid} className="mb-4 last:mb-0">
                            <p className="text-sm font-medium">
                              {ch?.title} · {tests.filter(Boolean).length}/{tests.length} simulated checks passed
                            </p>
                            <pre className="mt-2 max-h-48 overflow-auto rounded-lg bg-navy p-3 font-mono text-xs text-navy-foreground">{result.code[cid] ?? ch?.starter}</pre>
                          </div>
                        );
                      })}
                    </Panel>
                  )}
                </div>
              ) : (
                <EmptyState text={app.stage === "Assessment" ? (openInvite ? "Waiting for the candidate to complete the assessment." : "No invitation sent yet.") : "No assessment result for this application."} />
              )}
              {invitations.length > 0 && app.stage !== "Rejected" && (
                <Panel title="Invitation history" className="mt-6">
                  <ul className="divide-y text-sm">
                    {[...invitations].reverse().map((i) => (
                      <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <span className="font-mono text-xs">{i.tokenHint}</span>
                        <span className="text-xs text-muted-foreground">
                          created {i.sentAt}
                          {i.auto ? " (automatic)" : ""} · {i.attemptStatus} · email {i.delivery}
                          {i.sendCount ? ` (${i.sendCount} attempt${i.sendCount === 1 ? "" : "s"})` : ""}
                          {i.deliveryError && i.delivery === "Failed" ? ` · ${i.deliveryError}` : ""}
                          {i.revokedReason ? ` · ${i.revokedReason}` : ""}
                        </span>
                        <span className="flex items-center gap-2">
                          <StatusBadge value={i.status} />
                          <Link href={`/hr/assessments/results/${i.id}`} className="text-xs text-primary underline-offset-2 hover:underline">
                            Details
                          </Link>
                        </span>
                      </li>
                    ))}
                  </ul>
                </Panel>
              )}
            </TabsContent>

            {/* ------------------------------ Skill validation ------------------------------ */}
            <TabsContent value="skills">
              {sv && sv.hasAssessment ? (
                <Panel
                  title={`Skill confidence · overall ${sv.overall}%`}
                  action={<span className="text-xs text-muted-foreground">Confidence = 40% resume evidence + 60% assessment evidence · flag below {SKILL_CONFIDENCE_THRESHOLD}%</span>}
                >
                  {sv.flagged.length > 0 && (
                    <div className="mb-4 flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                      <p>
                        <b>Potential skill exaggeration:</b> {sv.flagged.join(", ")}. Claimed on the resume but assessment evidence is weak. This is a flag for interviewers to probe — not an automatic rejection.
                      </p>
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead className="text-left text-xs text-muted-foreground">
                        <tr>
                          <th className="py-2">Skill</th>
                          <th>Resume evidence</th>
                          <th>Assessment evidence</th>
                          <th>Confidence</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {sv.rows.map((r) => (
                          <tr key={r.skill}>
                            <td className="py-2.5 font-medium">{r.skill}</td>
                            <td>
                              <span className="font-mono text-xs">{r.resumeEvidence}%</span>
                              <p className="max-w-xs truncate text-[11px] text-muted-foreground" title={r.resumeSnippet}>
                                {r.resumeSnippet}
                              </p>
                            </td>
                            <td className="font-mono text-xs">{r.assessmentEvidence === null ? "—" : `${r.assessmentEvidence}%`}</td>
                            <td>
                              <ScorePill value={r.confidence} threshold={SKILL_CONFIDENCE_THRESHOLD} />
                            </td>
                            <td>{r.flag ? <StatusBadge value="Flagged" /> : !r.claimed ? <span className="text-[11px] text-muted-foreground">Not claimed</span> : null}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              ) : (
                <EmptyState text="Skill validation becomes available after the assessment is submitted." />
              )}
            </TabsContent>

            {/* ------------------------------ Interviews ------------------------------ */}
            <TabsContent value="interviews">
              <Panel
                title="Interviews & feedback"
                action={
                  app.stage === "Technical" && !scheduledTech ? (
                    <Button size="sm" onClick={() => setSchedule("Technical")}>
                      Schedule technical
                    </Button>
                  ) : app.stage === "HR Round" && !scheduledHr && !app.hrEvaluation ? (
                    <Button size="sm" onClick={() => setSchedule("HR")}>
                      Schedule HR
                    </Button>
                  ) : undefined
                }
              >
                {interviews.length ? (
                  <ul className="divide-y text-sm">
                    {interviews.map((i) => {
                      const fb = sel.feedbackFor(db, i.id);
                      return (
                        <li key={i.id} className="py-3 first:pt-0 last:pb-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-medium">
                                {i.round} <span className="text-xs text-muted-foreground">({i.kind})</span>
                              </p>
                              <p className="text-xs text-muted-foreground">
                                {i.interviewer} · {i.date} at {i.time} · {i.duration}m · {i.provider}
                                {i.rescheduledFrom && ` · rescheduled from ${i.rescheduledFrom}`}
                                {i.cancelReason && ` · ${i.cancelReason}`}
                              </p>
                              {i.meetingLink && i.status === "Scheduled" && (
                                <span className="flex flex-wrap items-center gap-2">
                                  <a href={i.meetingLink} target="_blank" rel="noopener noreferrer" className="break-all font-mono text-[11px] text-primary hover:underline">
                                    {i.meetingLink}
                                  </a>
                                  <LinkSourceBadge source={i.linkSource} />
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              <StatusBadge value={i.status} />
                              {i.status === "Scheduled" && (
                                <>
                                  {i.meetingLink && (
                                    <Button size="sm" variant="outline" asChild>
                                      <a href={i.meetingLink} target="_blank" rel="noopener noreferrer">
                                        View Meeting
                                      </a>
                                    </Button>
                                  )}
                                  <Button size="sm" variant="outline" onClick={() => setResched(i)}>
                                    Reschedule
                                  </Button>
                                  <Button size="sm" variant="ghost" onClick={() => setCancel(i)}>
                                    Cancel
                                  </Button>
                                </>
                              )}
                            </div>
                          </div>
                          {fb && (
                            <div className="mt-2 rounded-lg bg-muted/40 p-3 text-xs">
                              <p className="font-semibold">
                                {fb.overall}/5 · {fb.recommendation} {fb.updatedAt && <span className="font-normal text-muted-foreground">(edited {fb.updatedAt})</span>}
                              </p>
                              <div className="mt-1 flex flex-wrap gap-3 text-muted-foreground">
                                {fb.ratings.map((r) => (
                                  <span key={r.skill}>
                                    {r.skill}: <b className="text-foreground">{r.score}</b>
                                  </span>
                                ))}
                              </div>
                              <p className="mt-1">
                                <b>Strengths:</b> {fb.strengths}
                              </p>
                              <p>
                                <b>Weaknesses:</b> {fb.weaknesses}
                              </p>
                              <p className="mt-1 text-muted-foreground">“{fb.notes}”</p>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <EmptyState text="No interviews for this application yet." />
                )}
              </Panel>
              {techFeedback.length === 0 && app.stage === "Technical" && scheduledTech && <p className="mt-2 text-xs text-muted-foreground">Feedback appears here once the interviewer submits it from the interviewer portal.</p>}
            </TabsContent>

            {/* ------------------------------ HR & decision ------------------------------ */}
            <TabsContent value="decision">
              <div className="grid gap-6 lg:grid-cols-2">
                <Panel title="HR interview evaluation">
                  {app.hrEvaluation ? (
                    <dl className="grid grid-cols-2 gap-3 text-sm">
                      {[
                        ["Communication", `${app.hrEvaluation.communication}/5`],
                        ["Experience", `${app.hrEvaluation.experience}/5`],
                        ["Joining availability", app.hrEvaluation.joiningAvailability],
                        ["Notice period", app.hrEvaluation.noticePeriod],
                        ["Current CTC", app.hrEvaluation.currentCtc],
                        ["Expected CTC", app.hrEvaluation.expectedCtc],
                      ].map(([k, v]) => (
                        <div key={k}>
                          <dt className="text-xs text-muted-foreground">{k}</dt>
                          <dd className="font-medium">{v}</dd>
                        </div>
                      ))}
                      <div className="col-span-2">
                        <dt className="text-xs text-muted-foreground">Notes</dt>
                        <dd>{app.hrEvaluation.notes}</dd>
                      </div>
                    </dl>
                  ) : (
                    <EmptyState text={app.stage === "HR Round" ? "Not recorded yet." : "Available in the HR Round."} action={app.stage === "HR Round" ? <Button size="sm" asChild><Link href={`/hr/decisions?app=${app.id}`}>Open HR interview form</Link></Button> : undefined} />
                  )}
                </Panel>
                <Panel title="Final decision">
                  {app.decision ? (
                    <div className="space-y-2 text-sm">
                      <StatusBadge value={app.decision.outcome} />
                      <p>{app.decision.notes || "No notes."}</p>
                      <p className="text-xs text-muted-foreground">
                        by {app.decision.by} · {app.decision.at}
                      </p>
                    </div>
                  ) : (
                    <EmptyState text="No final decision yet." />
                  )}
                </Panel>
              </div>
            </TabsContent>

            {/* ------------------------------ Timeline ------------------------------ */}
            <TabsContent value="timeline">
              <Panel title={`Application history · ${job?.title}`}>
                <ol className="relative space-y-4 border-l pl-5">
                  {timeline.map((h, i) => (
                    <li key={i} className="relative">
                      <span className={cn("absolute -left-[26px] top-1 size-3 rounded-full border-2 border-background", h.stage === "Rejected" ? "bg-destructive" : "bg-primary")} />
                      <p className="text-sm">
                        <b>{h.stage}</b> — {h.note}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {h.actor} · {relTime(h.at)}
                      </p>
                    </li>
                  ))}
                </ol>
              </Panel>
              <Panel title="Related activity" className="mt-6">
                <ul className="space-y-2 text-sm">
                  {db.activity
                    .filter((a) => a.candidateId === c.id)
                    .slice(0, 15)
                    .map((a) => (
                      <li key={a.id} className="flex justify-between gap-3">
                        <span>
                          <b>{a.actor}</b> · {a.action} · <span className="text-muted-foreground">{a.target}</span>
                        </span>
                        <span className="shrink-0 font-mono text-xs text-muted-foreground">{relTime(a.at)}</span>
                      </li>
                    ))}
                  {!db.activity.some((a) => a.candidateId === c.id) && <li className="text-muted-foreground">No activity recorded.</li>}
                </ul>
              </Panel>
            </TabsContent>

            {/* ------------------------------ Notes ------------------------------ */}
            <TabsContent value="notes">
              <Panel title="Internal hiring notes">
                <div className="flex gap-2">
                  <Textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note visible to the HR team only…" />
                  <Button
                    disabled={!note.trim()}
                    onClick={async () => {
                      const r = await candidateActions.addNote(c.id, note.trim());
                      if (!r.ok) return toast.error(r.error);
                      setNote("");
                      toast.success("Note saved");
                    }}
                  >
                    Add
                  </Button>
                </div>
                <ul className="mt-4 space-y-2">
                  {c.notes.map((n) => (
                    <li key={n.id} className="rounded-lg border bg-card p-3 text-sm">
                      <p>{n.text}</p>
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        by {n.by} · {relTime(n.at)}
                      </p>
                    </li>
                  ))}
                  {!c.notes.length && <p className="text-sm text-muted-foreground">No notes yet.</p>}
                </ul>
              </Panel>
            </TabsContent>
          </Tabs>
        </>
      ) : (
        <EmptyState text="This candidate has no applications. Assign them to a job to start the workflow." action={<Button size="sm" onClick={() => setAssignOpen(true)}>Assign to job</Button>} />
      )}

      <EditCandidateDialog open={editOpen} onOpenChange={setEditOpen} candidateId={c.id} applicationId={app?.id} />
      <AssignDialog open={assignOpen} onOpenChange={setAssignOpen} candidateId={c.id} onAssigned={(id) => setAppId(id)} />
      {schedule && <ScheduleInterviewDialog open={!!schedule} onOpenChange={(o) => !o && setSchedule(null)} kind={schedule} applicationId={app?.id} />}
      <RescheduleDialog interview={resched} onOpenChange={(o) => !o && setResched(null)} />
      <CancelInterviewDialog interview={cancel} onOpenChange={(o) => !o && setCancel(null)} />
      <Dialog open={!!override} onOpenChange={(o) => !o && (setOverride(null), setMoveReason(""))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Move to {override}?</DialogTitle>
            <DialogDescription>
              Manual moves bypass the automated gates (screening, assessment, interviews). The reason is saved in the application history and the audit log.
            </DialogDescription>
          </DialogHeader>
          <Textarea rows={3} value={moveReason} onChange={(e) => setMoveReason(e.target.value)} placeholder="Reason (required)" aria-label="Reason for stage change" />
          <DialogFooter>
            <Button variant="outline" onClick={() => (setOverride(null), setMoveReason(""))}>
              Cancel
            </Button>
            <Button
              disabled={moveReason.trim().length < MIN_REASON || busy}
              onClick={async () => {
                if (!app || !override) return;
                setBusy(true);
                const r = await applicationActions.moveStage(app.id, override, moveReason.trim());
                setBusy(false);
                if (!r.ok) return toast.error(r.error);
                toast.success(`Moved to ${override}`);
                // Moving to Technical opens the scheduler with suitable interviewers ranked for this candidate.
                if (override === "Technical") setSchedule("Technical");
                setOverride(null);
                setMoveReason("");
              }}
            >
              Move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reject {c.name}?</DialogTitle>
            <DialogDescription>The reason is stored in the application history.</DialogDescription>
          </DialogHeader>
          <Textarea rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Reason" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejectOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={rejectReason.trim().length < MIN_REASON || busy}
              onClick={async () => {
                if (!app) return;
                setBusy(true);
                const r = await applicationActions.reject(app.id, rejectReason.trim());
                setBusy(false);
                if (!r.ok) return toast.error(r.error);
                setRejectOpen(false);
                setRejectReason("");
                toast("Candidate rejected");
              }}
            >
              <X className="size-4" /> Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{inviteReplace ? "Replace invitation" : "Send assessment invitation"}</DialogTitle>
            <DialogDescription>
              {db.assessments.find((a) => a.id === inviteTarget)?.name} for {c.name}. A one-time link, valid for 24 hours, is created and emailed.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Duration (minutes)">
              <Input type="number" min={10} max={180} value={inviteDuration} onChange={(e) => setInviteDuration(e.target.value)} aria-label="Duration (minutes)" />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInviteOpen(false)}>
              Cancel
            </Button>
            <Button disabled={busy} onClick={sendInvite}>
              <Send className="size-4" /> {busy ? "Creating…" : "Create invitation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!issued} onOpenChange={(o) => !o && setIssued(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Invitation link</DialogTitle>
            <DialogDescription>
              {issued?.delivery.sent ? "The link was emailed to the candidate." : `Email not sent: ${issued && !issued.delivery.sent ? issued.delivery.error : ""}`} This link is shown only once; copy it now if you need to share it yourself.
            </DialogDescription>
          </DialogHeader>
          <div className="break-all rounded-md border bg-card px-2 py-1.5 font-mono text-xs" data-testid="invite-link">
            {issued?.link}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => issued && navigator.clipboard?.writeText(issued.link).then(() => toast.success("Link copied"), () => toast.error("Copy failed"))}>
              <Copy className="size-4" /> Copy link
            </Button>
            <Button asChild>
              <a href={issued?.link} target="_blank" rel="noreferrer noopener">
                <ExternalLink className="size-4" /> Open candidate portal
              </a>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={!!revokeTarget}
        onOpenChange={(o) => !o && setRevokeTarget(null)}
        title="Revoke this invitation?"
        description="The link stops working immediately. If the candidate has already started, the attempt is closed without a score (saved answers are kept for the record)."
        confirmLabel="Revoke"
        destructive
        onConfirm={async () => {
          if (!revokeTarget) return;
          const r = await assessmentActions.revokeInvitation(revokeTarget);
          setRevokeTarget(null);
          if (!r.ok) return toast.error(r.error);
          toast("Invitation revoked");
        }}
      />
      <ConfirmDialog
        open={!!reissueKind}
        onOpenChange={(o) => !o && setReissueKind(null)}
        title={reissueKind === "reset" ? `Reset ${c.name}'s assessment?` : `Resend the invite to ${c.name}?`}
        description={
          reissueKind === "reset"
            ? `${c.name} gets a different assessment (new questions and coding for ${job?.title ?? "this job"}) and a new link valid for 24 hours. The previous result stays in the history${app?.stage === "Rejected" ? ", and the application moves back to the Assessment stage" : ""}. Resets left after this: ${resetsLeft - 1} of ${REISSUE_LIMIT}.`
            : `${c.name} gets a new assessment (new questions and coding for ${job?.title ?? "this job"}) and a new link valid for 24 hours. Any current link stops working. Resends left after this: ${resendsLeft - 1} of ${REISSUE_LIMIT}.`
        }
        confirmLabel={reissueKind === "reset" ? "Reset assessment" : "Resend invite"}
        onConfirm={() => reissueKind && doReissue(reissueKind)}
      />
      <ConfirmDialog
        open={delOpen}
        onOpenChange={setDelOpen}
        title={`Delete ${c.name}?`}
        description="Permanently removes the candidate with all applications, history, results, interviews and feedback. Not allowed once an offer or hire exists."
        confirmLabel="Delete"
        destructive
        onConfirm={async () => {
          const r = await candidateActions.remove(c.id);
          if (!r.ok) return toast.error(r.error);
          toast.success("Candidate deleted");
          router.push("/hr/candidates");
        }}
      />
    </>
  );
}

function EditCandidateDialog({ open, onOpenChange, candidateId, applicationId }: { open: boolean; onOpenChange: (o: boolean) => void; candidateId: string; applicationId?: string }) {
  const db = useDb();
  const c = sel.candidate(db, candidateId);
  const [f, setF] = useState({ name: "", email: "", phone: "", location: "", designation: "", experience: "0" });
  const [skills, setSkills] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (open && c) {
      setF({ name: c.name, email: c.email, phone: c.phone, location: c.location, designation: c.designation, experience: String(c.experience) });
      setSkills(c.skills);
      setErrors({});
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return null;
  void applicationId;
  const save = async () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 2) e.name = "Name is required";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) e.email = "Valid email required";
    if (!/^\+?[\d\s-]{8,}$/.test(f.phone)) e.phone = "Valid phone required";
    if (!(Number(f.experience) >= 0)) e.experience = "0 or more";
    if (!skills.length) e.skills = "At least one skill";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    const r = await candidateActions.update(c.id, { name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim(), location: f.location.trim(), designation: f.designation.trim(), experience: Number(f.experience), skills, verifiedByHr: true });
    setSaving(false);
    if (!r.ok) {
      if (/email/i.test(r.error)) setErrors({ email: r.error });
      else if (/phone/i.test(r.error)) setErrors({ phone: r.error });
      return toast.error(r.error);
    }
    toast.success("Candidate updated");
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit candidate</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name *" error={errors.name}>
            <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </Field>
          <Field label="Email *" error={errors.email}>
            <Input value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
          </Field>
          <Field label="Phone *" error={errors.phone}>
            <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </Field>
          <Field label="Location">
            <Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} />
          </Field>
          <Field label="Designation">
            <Input value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} />
          </Field>
          <Field label="Experience (yrs) *" error={errors.experience}>
            <Input type="number" value={f.experience} onChange={(e) => setF({ ...f, experience: e.target.value })} />
          </Field>
          <div className="space-y-1.5 sm:col-span-2">
            <p className="text-sm font-medium">Skills *</p>
            <SkillPicker value={skills} onChange={setSkills} />
            {errors.skills && <p className="text-xs text-destructive">{errors.skills}</p>}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={save} disabled={saving}>
            <Check className="size-4" /> Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AssignDialog({ open, onOpenChange, candidateId, onAssigned }: { open: boolean; onOpenChange: (o: boolean) => void; candidateId: string; onAssigned: (appId: string) => void }) {
  const db = useDb();
  const taken = new Set(db.applications.filter((a) => a.candidateId === candidateId).map((a) => a.jobId));
  const avail = db.jobs.filter((j) => j.status === "Active" && !taken.has(j.id));
  const [jobId, setJobId] = useState("");
  const [assigning, setAssigning] = useState(false);
  useEffect(() => {
    if (open) setJobId(avail[0]?.id ?? "");
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign to another job</DialogTitle>
          <DialogDescription>Creates a new application for the same candidate profile (stage Applied). A candidate can apply to each job only once.</DialogDescription>
        </DialogHeader>
        {avail.length ? (
          <FilterSelect value={jobId} onChange={setJobId} options={avail.map((j) => ({ value: j.id, label: `${j.title} · ${j.location}` }))} />
        ) : (
          <p className="text-sm text-muted-foreground">The candidate has already applied to every active job.</p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            disabled={!jobId || assigning}
            onClick={async () => {
              setAssigning(true);
              const r = await candidateActions.assignToJob(candidateId, jobId);
              setAssigning(false);
              if (!r.ok) return toast.error(r.error);
              onAssigned(r.value.id);
              toast.success(`Application created for ${sel.jobTitle(db, jobId)}`);
              onOpenChange(false);
            }}
          >
            <PlayCircle className="size-4" /> Assign to job
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

