"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, Check, CheckCircle2, ChevronsUpDown, ClipboardCheck, Loader2, MessageSquareWarning, RotateCcw, Send, ShieldCheck, Undo2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EmptyState, Field, Panel, StatusBadge } from "@/components/ui-kit";
import { useViewer } from "@/components/session";
import { jobApprovalActions, type Approver, type JobApprovalEvent } from "@/lib/mock/store";
import type { Job } from "@/lib/mock/types";
import { jobApprovalSchema, type JobApprovalDTO } from "@/lib/validation/job";
import { cn } from "@/lib/utils";

/** Badge label for a job's approval state. */
export const approvalLabel = (s: Job["approvalStatus"]) => ({ "Not submitted": "Not submitted", Pending: "Pending approval", Approved: "Approved", "Changes requested": "Changes requested", Rejected: "Approval rejected" })[s] ?? s;

/** Eligible approvers for a department; reloads when it changes and ignores stale responses. */
export function useApprovers(department: string, jobId: string | undefined, enabled: boolean) {
  const [state, setState] = useState<{ list: Approver[] | null; error: string | null }>({ list: null, error: null });
  useEffect(() => {
    if (!enabled || !department) return;
    let live = true;
    setState({ list: null, error: null });
    jobApprovalActions
      .approvers(department, jobId)
      .then((list) => live && setState({ list, error: null }))
      .catch((e) => live && setState({ list: [], error: e instanceof Error ? e.message : "Couldn't load approvers." }));
    return () => {
      live = false;
    };
  }, [department, jobId, enabled]);
  return state;
}

function ApproverPicker({ value, onChange, approvers }: { value: string; onChange: (id: string) => void; approvers: Approver[] }) {
  const [open, setOpen] = useState(false);
  const chosen = approvers.find((a) => a.id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal">
          <span className={cn("truncate", !chosen && "text-muted-foreground")}>{chosen ? `${chosen.name} · ${chosen.title}` : "Select an approver"}</span>
          <ChevronsUpDown className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[--radix-popover-trigger-width] p-0" align="start">
        <Command>
          <CommandInput placeholder="Search approvers…" />
          <CommandList>
            <CommandEmpty>No approver found.</CommandEmpty>
            <CommandGroup>
              {approvers.map((a) => (
                <CommandItem key={a.id} value={`${a.name} ${a.email} ${a.title}`} onSelect={() => (onChange(a.id), setOpen(false))}>
                  <Check className={cn("size-4", a.id === value ? "opacity-100 text-primary" : "opacity-0")} />
                  <span className="flex-1">
                    <span className="block text-sm">{a.name}</span>
                    <span className="block text-xs text-muted-foreground">
                      {a.title} · {a.email}
                    </span>
                  </span>
                  {a.pending > 0 && <span className="text-xs text-muted-foreground">{a.pending} pending</span>}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Pick one eligible approver and submit. `onSubmit` receives the approver and note; used by the job
 * form (create the draft, then submit) and by the job page (submit, resubmit, reassign).
 */
export function SubmitForApprovalDialog({
  open,
  onOpenChange,
  department,
  jobId,
  currentApproverId,
  title = "Submit for approval",
  onSubmit,
  onSaveDraft,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  department: string;
  jobId?: string;
  currentApproverId?: string | null;
  title?: string;
  onSubmit: (approverUserId: string, note: string) => Promise<boolean>;
  /** offered when nobody can approve (create flow) */
  onSaveDraft?: () => void;
}) {
  const { list, error } = useApprovers(department, jobId, open);
  const [approver, setApprover] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) (setApprover(""), setNote(""));
  }, [open]);
  const choices = (list ?? []).filter((a) => a.id !== currentApproverId);
  const none = list !== null && choices.length === 0;

  const submit = async () => {
    if (!approver) return void toast.error("Choose an approver.");
    setBusy(true);
    const ok = await onSubmit(approver, note.trim());
    setBusy(false);
    if (ok) onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>The job stays a draft until the approver approves it; then it goes live automatically.</DialogDescription>
        </DialogHeader>
        {list === null ? (
          <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading approvers…
          </div>
        ) : none ? (
          <div className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
            <p>
              {error ?? (
                <>
                  No {currentApproverId ? "other " : ""}approver is available for <b>{department}</b>. An approver must be an activated interviewer in this department with <b>Can approve jobs</b> enabled (Interviewers → Edit → Advanced settings).
                  {onSaveDraft ? " You can save the job as a draft and submit it later." : ""}
                </>
              )}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <Field label={`Approver (${department}) *`}>
              <ApproverPicker value={approver} onChange={setApprover} approvers={choices} />
            </Field>
            <Field label="Message to the approver (optional)">
              <Textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything they should know…" />
            </Field>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          {none && onSaveDraft ? (
            <Button onClick={() => (onSaveDraft(), onOpenChange(false))}>Save as draft</Button>
          ) : (
            <Button onClick={submit} disabled={busy || !approver || none}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />} Submit for approval
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Reason dialog for request changes / reject / override (validated with the shared schema). */
function ReasonDialog({ open, onOpenChange, action, title, description, confirmLabel, destructive, optional, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; action: JobApprovalDTO["action"]; title: string; description: string; confirmLabel: string; destructive?: boolean; optional?: boolean; onDone: (note: string) => Promise<boolean> }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) (setNote(""), setError(null));
  }, [open]);
  const go = async () => {
    const parsed = jobApprovalSchema.safeParse({ action, note });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? "Check the comment.");
    setBusy(true);
    const ok = await onDone(note.trim());
    setBusy(false);
    if (ok) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <Field label={optional ? "Comment (optional)" : "Reason *"} error={error ?? undefined}>
          <Textarea rows={4} maxLength={1000} value={note} onChange={(e) => (setNote(e.target.value), setError(null))} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={go} disabled={busy} variant={destructive ? "destructive" : "default"}>
            {busy && <Loader2 className="size-4 animate-spin" />} {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const act = async (jobId: string, input: JobApprovalDTO, success: string) => {
  const r = await jobApprovalActions.act(jobId, input);
  if (!r.ok) return toast.error(r.error), false;
  const failed = r.value.emails.filter((e) => !e.sent);
  if (failed.length) toast.warning(`${success} The email to ${failed.map((f) => f.to).join(", ")} couldn't be sent.`);
  else toast.success(success);
  return true;
};

export function ApprovalHistory({ events }: { events: JobApprovalEvent[] | null }) {
  if (events === null) return <Loader2 className="size-4 animate-spin text-muted-foreground" />;
  if (!events.length) return <p className="text-xs text-muted-foreground">No approval activity yet.</p>;
  return (
    <ol className="space-y-2 border-l pl-4">
      {[...events].reverse().map((e, i) => (
        <li key={i} className="text-xs">
          <p>
            <span className="font-medium text-foreground">{e.action}</span>
            {e.approver && (e.action === "Submitted" || e.action === "Reassigned") ? ` to ${e.approver}` : ""} · {e.actor}
          </p>
          <p className="text-muted-foreground">{e.at}</p>
          {e.note && <p className="mt-0.5 whitespace-pre-line text-muted-foreground">“{e.note}”</p>}
        </li>
      ))}
    </ol>
  );
}

function useHistory(jobId: string, version: string) {
  const [events, setEvents] = useState<JobApprovalEvent[] | null>(null);
  useEffect(() => {
    let live = true;
    jobApprovalActions
      .history(jobId)
      .then((e) => live && setEvents(e))
      .catch(() => live && setEvents([]));
    return () => {
      live = false;
    };
  }, [jobId, version]);
  return events;
}

/** HR job page: approval state, the approver's comment, actions and history. */
export function JobApprovalPanel({ job }: { job: Job }) {
  const viewer = useViewer();
  const isAdmin = viewer.role === "admin";
  const version = `${job.approvalStatus}|${job.approverUserId}|${job.approvalDecidedAt}|${job.approvalRequestedAt}|${job.status}`;
  const events = useHistory(job.id, version);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const s = job.approvalStatus;
  const canSubmit = job.status === "Draft" && s !== "Approved" && s !== "Pending";
  const ownJob = job.createdById === viewer.id;

  return (
    <Panel title="Approval" action={<StatusBadge value={approvalLabel(s)} />}>
      <div className="space-y-3 text-sm">
        {s === "Pending" && (
          <p>
            Waiting for <b>{job.approverName ?? "the approver"}</b>
            {job.approvalRequestedBy ? ` · requested by ${job.approvalRequestedBy}` : ""}
            {job.approvalRequestedAt ? ` on ${job.approvalRequestedAt}` : ""}. The job goes live when they approve it.
          </p>
        )}
        {s === "Not submitted" && <p className="text-muted-foreground">This job needs approval before it can go live. Submit it to an approver in {job.department}.</p>}
        {(s === "Changes requested" || s === "Rejected") && (
          <div className={cn("rounded-lg border p-3", s === "Rejected" ? "border-destructive/30 bg-destructive/5" : "border-warning/40 bg-warning/10")}>
            <p className="font-medium">
              {s === "Rejected" ? "Not approved" : "Changes requested"} by {job.approverName ?? "the approver"}
              {job.approvalDecidedAt ? ` · ${job.approvalDecidedAt}` : ""}
            </p>
            {job.approvalNote && <p className="mt-1 whitespace-pre-line text-muted-foreground">{job.approvalNote}</p>}
            <p className="mt-1 text-xs text-muted-foreground">Edit the job if needed, then submit it again.</p>
          </div>
        )}
        {s === "Approved" && (
          <p className="text-muted-foreground">
            {job.approverName ? `Approved by ${job.approverName}` : "Approved"}
            {job.approvalDecidedAt ? ` on ${job.approvalDecidedAt}` : ""}. Editing the title, department, experience, description, education or skills needs a new approval.
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {canSubmit && (
            <Button size="sm" onClick={() => setSubmitOpen(true)}>
              <Send className="size-4" /> {s === "Not submitted" ? "Submit for approval" : "Submit again"}
            </Button>
          )}
          {s === "Pending" && (
            <>
              <Button size="sm" variant="outline" onClick={() => setSubmitOpen(true)}>
                <RotateCcw className="size-4" /> Change approver
              </Button>
              <Button size="sm" variant="outline" onClick={() => setWithdrawOpen(true)}>
                <Undo2 className="size-4" /> Withdraw request
              </Button>
            </>
          )}
          {isAdmin && s !== "Approved" && ["Draft", "Closed"].includes(job.status) && (
            <Button size="sm" variant="outline" onClick={() => setOverrideOpen(true)} disabled={ownJob} title={ownJob ? "You can't approve a job you created" : undefined}>
              <ShieldCheck className="size-4" /> Approve as admin
            </Button>
          )}
        </div>

        <div className="border-t pt-3">
          <p className="mb-2 text-xs font-semibold text-muted-foreground">History</p>
          <ApprovalHistory events={events} />
        </div>
      </div>

      <SubmitForApprovalDialog
        open={submitOpen}
        onOpenChange={setSubmitOpen}
        department={job.department}
        jobId={job.id}
        currentApproverId={s === "Pending" ? job.approverUserId : null}
        title={s === "Pending" ? "Change approver" : "Submit for approval"}
        onSubmit={(approverUserId, note) => act(job.id, { action: "submit", approverUserId, note }, s === "Pending" ? "Approver changed." : "Submitted for approval.")}
      />
      <ReasonDialog open={withdrawOpen} onOpenChange={setWithdrawOpen} action="withdraw" optional title="Withdraw the approval request?" description="The job goes back to draft and the approver is told no action is needed." confirmLabel="Withdraw" onDone={(note) => act(job.id, { action: "withdraw", note }, "Approval request withdrawn.")} />
      <ReasonDialog
        open={overrideOpen}
        onOpenChange={setOverrideOpen}
        action="override"
        title="Approve as admin"
        description="The job is approved without the assigned approver and goes live now. Your reason is recorded in the approval history and audit log."
        confirmLabel="Approve and activate"
        onDone={(note) => act(job.id, { action: "override", note }, "Job approved and activated.")}
      />
    </Panel>
  );
}

/* ------------------------------------------------------------------ */
/* Interviewer portal: job approvals assigned to me                     */
/* ------------------------------------------------------------------ */
type Mine = Awaited<ReturnType<typeof jobApprovalActions.mine>>;

function JobSummary({ job }: { job: Job }) {
  return (
    <div className="space-y-3 text-sm">
      <p className="text-muted-foreground">
        {job.department} · {job.location} · {job.minExp}–{job.maxExp} yrs · {job.vacancies} vacanc{job.vacancies === 1 ? "y" : "ies"} · {job.type} · {job.salary}
      </p>
      <p className="whitespace-pre-line">{job.summary}</p>
      {job.responsibilities.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-semibold text-muted-foreground">Responsibilities</p>
          <ul className="list-disc pl-5">
            {job.responsibilities.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      <p>
        <span className="text-xs font-semibold text-muted-foreground">Education: </span>
        {job.education}
      </p>
      <div>
        <p className="mb-1 text-xs font-semibold text-muted-foreground">Required skills</p>
        <div className="flex flex-wrap gap-1.5">
          {job.skills.map((s) => (
            <span key={s} className="rounded-md bg-accent px-2 py-0.5 text-xs text-accent-foreground">
              {s}
            </span>
          ))}
        </div>
      </div>
      {job.optionalSkills.length > 0 && (
        <p className="text-xs text-muted-foreground">Nice to have: {job.optionalSkills.join(", ")}</p>
      )}
    </div>
  );
}

export function JobApprovalsInbox({ className }: { className?: string }) {
  const [data, setData] = useState<Mine | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [reason, setReason] = useState<null | "request_changes" | "reject" | "approve">(null);
  const load = () =>
    jobApprovalActions
      .mine()
      .then((d) => (setData(d), setError(null)))
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load job approvals."));
  useEffect(() => {
    void load();
  }, []);

  if (error)
    return (
      <Panel title="Job approvals" className={className}>
        <p className="text-sm text-destructive">{error}</p>
      </Panel>
    );
  if (!data) return null;
  // nothing to show for interviewers without the permission and without assignments
  if (!data.canApprove && !data.jobs.length) return null;
  const pending = data.jobs.filter((j) => j.assignedToMe && j.job.approvalStatus === "Pending");
  const open = data.jobs.find((j) => j.job.id === openId);
  const decide = async (action: "approve" | "request_changes" | "reject", note: string) => {
    if (!open) return false;
    const label = action === "approve" ? "Job approved. It's now live." : action === "reject" ? "Job rejected." : "Changes requested.";
    const ok = await act(open.job.id, { action, note } as JobApprovalDTO, label);
    if (ok) (setOpenId(null), void load());
    return ok;
  };

  return (
    <div id="job-approvals" className={className}>
      <Panel title={`Job approvals${pending.length ? ` (${pending.length} waiting)` : ""}`}>
        {!data.jobs.length ? (
          <EmptyState text="No job postings are waiting for your approval." />
        ) : (
          <ul className="divide-y">
            {data.jobs.map(({ job, assignedToMe }) => (
              <li key={job.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center">
                <div className="flex-1">
                  <p className="text-sm font-medium">{job.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {job.department} · requested by {job.approvalRequestedBy ?? "HR"}
                    {job.approvalRequestedAt ? ` · ${job.approvalRequestedAt}` : ""}
                  </p>
                </div>
                <StatusBadge value={!assignedToMe && job.approvalStatus === "Pending" ? "Reassigned" : approvalLabel(job.approvalStatus)} />
                <Button size="sm" variant={assignedToMe && job.approvalStatus === "Pending" ? "default" : "outline"} onClick={() => setOpenId(job.id)}>
                  {assignedToMe && job.approvalStatus === "Pending" ? (
                    <>
                      <ClipboardCheck className="size-4" /> Review
                    </>
                  ) : (
                    "View"
                  )}
                </Button>
              </li>
            ))}
          </ul>
        )}
        {!data.canApprove && <p className="mt-2 text-xs text-muted-foreground">Your job-approval permission is turned off, so you can't act on requests. Ask HR if this is a mistake.</p>}
      </Panel>

      <Dialog open={!!open} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {open && (
            <>
              <DialogHeader>
                <DialogTitle className="flex flex-wrap items-center gap-2">
                  {open.job.title} <StatusBadge value={approvalLabel(open.job.approvalStatus)} />
                </DialogTitle>
                <DialogDescription>
                  Requested by {open.job.approvalRequestedBy ?? "HR"}
                  {open.job.approvalRequestedAt ? ` on ${open.job.approvalRequestedAt}` : ""}. Approving makes the job live.
                </DialogDescription>
              </DialogHeader>
              <JobSummary job={open.job} />
              <div className="border-t pt-3">
                <p className="mb-2 text-xs font-semibold text-muted-foreground">History</p>
                <ApprovalHistory events={open.events} />
              </div>
              {open.assignedToMe && open.job.approvalStatus === "Pending" && data.canApprove ? (
                <DialogFooter className="gap-2 sm:justify-between">
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={() => setReason("reject")}>
                      <XCircle className="size-4 text-destructive" /> Reject
                    </Button>
                    <Button variant="outline" onClick={() => setReason("request_changes")}>
                      <MessageSquareWarning className="size-4" /> Request changes
                    </Button>
                  </div>
                  <Button onClick={() => setReason("approve")}>
                    <CheckCircle2 className="size-4" /> Approve
                  </Button>
                </DialogFooter>
              ) : (
                <DialogFooter className="items-center sm:justify-between">
                  <p className="text-xs text-muted-foreground">{open.assignedToMe && open.job.approvalStatus === "Pending" ? "Your job-approval permission is turned off." : "No action needed from you."}</p>
                  <Button variant="outline" onClick={() => setOpenId(null)}>
                    Close
                  </Button>
                </DialogFooter>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>
      <ReasonDialog open={reason === "approve"} onOpenChange={(o) => !o && setReason(null)} action="approve" optional title="Approve this job?" description="The job goes live immediately and HR is notified." confirmLabel="Approve" onDone={(n) => decide("approve", n)} />
      <ReasonDialog open={reason === "request_changes"} onOpenChange={(o) => !o && setReason(null)} action="request_changes" title="Request changes" description="The job stays a draft. Tell HR what to change; they can submit it again." confirmLabel="Request changes" onDone={(n) => decide("request_changes", n)} />
      <ReasonDialog open={reason === "reject"} onOpenChange={(o) => !o && setReason(null)} action="reject" destructive title="Reject this job?" description="The job stays a draft and HR is told why." confirmLabel="Reject" onDone={(n) => decide("reject", n)} />
    </div>
  );
}
