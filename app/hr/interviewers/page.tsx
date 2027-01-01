"use client";

import { DEPARTMENT_NAMES } from "@/lib/departments";
import { InterviewerFormDialog } from "@/components/interviewer-form-dialog";
import { useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertCircle, ExternalLink, Loader2, Mail, Pencil, Phone, Plus, Search, Send, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmptyState, FilterSelect, Initials, opts, PageHeader, Panel, StatusBadge } from "@/components/ui-kit";
import { interviewerActions, useDb } from "@/lib/mock/store";
import type { Interviewer } from "@/lib/mock/types";
import { rankInterviewers, todayIn, weekStartOf, addDays } from "@/lib/scheduling";

const defaultDepartments = DEPARTMENT_NAMES;

const STATUS_FILTERS = ["Pending activation", "Active", "Inactive"];

export default function InterviewersPage() {
  const db = useDb();
  const jobs = db.jobs.filter((j) => j.status === "Active");
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [search, setSearch] = useState("");
  const [deptFilter, setDeptFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Interviewer | null>(null);

  // Delete dialog state
  const [deletingInterviewer, setDeletingInterviewer] = useState<Interviewer | null>(null);

  const job = db.jobs.find((j) => j.id === jobId);
  // Same deterministic ranking the scheduler uses, previewed for the job's minimum experience.
  const weekLoad = useMemo(() => {
    const from = weekStartOf(todayIn());
    const to = addDays(from, 7);
    const m = new Map<string, number>();
    for (const i of db.interviews) if (i.status !== "Cancelled" && i.date >= from && i.date < to) m.set(i.interviewerId, (m.get(i.interviewerId) ?? 0) + 1);
    return m;
  }, [db.interviews]);
  const recs = useMemo(
    () =>
      job
        ? rankInterviewers(
            { jobSkills: job.skills, candidateSkills: [], candidateExperience: job.minExp ?? 0, department: job.department },
            db.interviewers.map((i) => ({ ...i, accountActive: i.accountStatus === "Active" })),
            (id) => weekLoad.get(id) ?? 0,
          ).filter((r) => r.eligible)
        : [],
    [job, db.interviewers, weekLoad],
  );

  // Filter interviewers
  const filteredInterviewers = db.interviewers.filter((p) => {
    const matchDept = deptFilter === "all" || p.department === deptFilter;
    const matchStatus = statusFilter === "all" || p.accountStatus === statusFilter;
    const matchSearch =
      search.trim() === "" ||
      p.name.toLowerCase().includes(search.toLowerCase()) ||
      p.title.toLowerCase().includes(search.toLowerCase()) ||
      p.email.toLowerCase().includes(search.toLowerCase()) ||
      p.skills.some((s) => s.toLowerCase().includes(search.toLowerCase())) ||
      p.domains.some((d) => d.toLowerCase().includes(search.toLowerCase()));
    return matchDept && matchStatus && matchSearch;
  });

  const openCreateModal = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEditModal = (iv: Interviewer) => {
    setEditing(iv);
    setModalOpen(true);
  };

  const handleDelete = async () => {
    if (!deletingInterviewer) return;
    setBusyId(deletingInterviewer.id);
    const res = await interviewerActions.remove(deletingInterviewer.id);
    setBusyId(null);
    if (res.ok) toast.success(`Interviewer "${deletingInterviewer.name}" deleted`);
    else toast.error(res.error);
    setDeletingInterviewer(null);
  };

  const resend = async (p: Interviewer) => {
    setBusyId(p.id);
    const res = await interviewerActions.resendInvite(p.id);
    setBusyId(null);
    if (!res.ok) return toast.error(res.error);
    const d = res.value.delivery;
    if (d?.sent) toast.success(`A new activation link was sent to ${p.email}. Earlier links no longer work.`);
    else toast.warning(`The activation email couldn't be sent${d && !d.sent ? `: ${d.error}` : ""}.`);
  };

  const toggleActive = async (p: Interviewer) => {
    setBusyId(p.id);
    const res = await interviewerActions.update(p.id, { active: p.accountStatus !== "Active" });
    setBusyId(null);
    if (!res.ok) return toast.error(res.error);
    toast.success(p.accountStatus === "Active" ? `${p.name} can no longer sign in.` : `${p.name} can sign in again.`);
  };

  return (
    <>
      <PageHeader
        title="Interviewers"
        description="Interview panel, accounts, skills and workload. New interviewers get an activation email and can sign in once they set a password."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={openCreateModal} className="gap-1.5">
              <Plus className="size-4" /> Add interviewer
            </Button>
          </div>
        }
      />

      {/* AI Recommendation Preview Panel */}
      <Panel
        title="Who would be recommended?"
        className="mb-6"
        action={
          <div className="flex items-center gap-2">
            <FilterSelect
              value={jobId}
              onChange={setJobId}
              options={jobs.map((j) => ({ value: j.id, label: j.title }))}
              className="w-52"
            />
          </div>
        }
      >
        <ol className="grid gap-2 md:grid-cols-2">
          {recs.slice(0, 4).map((r, i) => (
            <li key={r.id} className="flex items-start gap-3 rounded-lg border bg-card p-3 shadow-xs">
              <span className="font-mono text-sm text-muted-foreground">#{i + 1}</span>
              <div className="flex-1">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  {i === 0 && <Sparkles className="size-3.5 text-primary" />} {r.name}
                </p>
                <p className="text-[11px] text-muted-foreground">{r.reasons.join(" · ")}</p>
              </div>
              <span className="font-mono text-lg font-semibold text-primary">{r.score}</span>
            </li>
          ))}
          {recs.length === 0 && <li className="text-sm text-muted-foreground">No active interviewer has the skills for this job yet.</li>}
        </ol>
        <p className="mt-3 text-[11px] text-muted-foreground">
          Score = required-skill coverage (45) + candidate-skill overlap (10) + domain (15) + seniority (15) + weekly load (15). Only activated interviewers with a matching skill are eligible.
        </p>
      </Panel>

      {/* Search and Filters Bar */}
      <div className="mb-5 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search interviewers by name, email, skills, or title..."
            className="bg-card pl-9 text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <FilterSelect
            value={deptFilter}
            onChange={setDeptFilter}
            options={opts("All departments", defaultDepartments)}
            className="w-44"
          />
          <FilterSelect value={statusFilter} onChange={setStatusFilter} options={opts("All accounts", STATUS_FILTERS)} className="w-44" />
        </div>
      </div>

      {/* Interviewers Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {filteredInterviewers.map((p) => {
          const thisWeek = weekLoad.get(p.id) ?? 0;
          const counts = p.counts ?? { scheduled: 0, completed: 0, pendingFeedback: 0, total: 0 };
          const util = Math.min(100, Math.round((thisWeek / Math.max(1, p.maxPerWeek)) * 100));
          const status = p.accountStatus ?? "Pending activation";

          return (
            <div
              key={p.id}
              className="group relative flex flex-col justify-between rounded-xl border bg-card p-5 shadow-card transition hover:border-primary/40 hover:shadow-glow"
            >
              <div>
                <div className="flex items-start gap-3">
                  <Initials name={p.name} className="size-11 text-sm shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between">
                      <Link href={`/hr/interviewers/${p.id}`} className="truncate font-semibold text-foreground hover:underline">
                        {p.name}
                      </Link>
                      <StatusBadge value={status} />
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {p.canApproveJobs && <span className="mr-1 rounded bg-success/10 px-1.5 py-0.5 text-[10px] font-medium text-success">Approves jobs</span>}
                      {p.title} · {p.experienceYears}y exp
                    </p>
                    <p className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                      <Mail className="size-3" /> {p.email}
                    </p>
                    {p.phone && (
                      <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                        <Phone className="size-3" /> {p.phone}
                      </p>
                    )}
                    {status === "Pending activation" && p.invite && (
                      <p className={`mt-0.5 text-[11px] ${p.invite.expired || p.invite.delivery === "Failed" ? "text-destructive" : "text-muted-foreground"}`}>
                        {p.invite.delivery === "Failed" ? "Activation email failed to send" : p.invite.expired ? "Activation link expired" : `Invite sent ${p.invite.sentAt}, expires ${p.invite.expiresAt}`}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1">
                  {p.skills.map((s) => (
                    <span key={s} className="rounded bg-accent px-1.5 py-0.5 text-[11px] text-accent-foreground font-medium">
                      {s}
                    </span>
                  ))}
                </div>

                <p className="mt-2 text-[11px] text-muted-foreground">
                  <strong className="text-foreground font-medium">Domains:</strong> {p.domains.join(", ")}
                </p>

                {p.bio && (
                  <p className="mt-2 line-clamp-2 text-xs text-muted-foreground italic">&ldquo;{p.bio}&rdquo;</p>
                )}

                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  {[
                    ["Scheduled", counts.scheduled],
                    ["Awaiting feedback", counts.pendingFeedback],
                    ["Completed", counts.completed],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded-lg bg-muted/40 py-2">
                      <p className="font-mono text-sm font-semibold">{v}</p>
                      <p className="text-[10px] text-muted-foreground">{k}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-4 border-t border-border pt-3">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
                  <span>This week: {thisWeek}/{p.maxPerWeek}</span>
                  <span>{p.availability.length ? `${p.availability.length} published slots` : "Any working hour"}</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className={`h-full rounded-full transition-all ${util >= 80 ? "bg-warning" : "bg-ai"}`}
                    style={{ width: `${util}%` }}
                  />
                </div>

                {/* Edit & Delete Actions */}
                <div className="mt-3 flex flex-wrap items-center justify-end gap-1.5">
                  {busyId === p.id && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
                  {status === "Pending activation" && (
                    <Button size="sm" variant="ghost" disabled={busyId === p.id} onClick={() => resend(p)} className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground">
                      <Send className="size-3.5" /> Resend invite
                    </Button>
                  )}
                  {status !== "Pending activation" && (
                    <Button size="sm" variant="ghost" disabled={busyId === p.id} onClick={() => toggleActive(p)} className="h-8 text-xs text-muted-foreground hover:text-foreground">
                      {status === "Active" ? "Deactivate" : "Reactivate"}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" asChild className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground">
                    <Link href={`/hr/interviewers/${p.id}`}>
                      <ExternalLink className="size-3.5" /> View
                    </Link>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => openEditModal(p)}
                    className="h-8 gap-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <Pencil className="size-3.5" /> Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setDeletingInterviewer(p)}
                    className="h-8 gap-1 text-xs text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" /> Delete
                  </Button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {filteredInterviewers.length === 0 && (
        <EmptyState text={search ? "No interviewers match your search filter." : "No interviewers found."} />
      )}

      {/* Add / Edit Interviewer Dialog */}
      <InterviewerFormDialog open={modalOpen} onOpenChange={setModalOpen} editing={editing} />

      {/* Delete Confirmation Alert Dialog */}
      <AlertDialog open={!!deletingInterviewer} onOpenChange={(o) => !o && setDeletingInterviewer(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <AlertCircle className="size-5" /> Delete interviewer?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deletingInterviewer?.name}</strong> and their login account?
              {deletingInterviewer && (() => {
                const c = deletingInterviewer.counts;
                if (c && c.scheduled + c.pendingFeedback > 0) {
                  return (
                    <span className="mt-2 block rounded-md bg-destructive/15 p-2.5 text-xs text-destructive font-medium border border-destructive/30">
                      Can&apos;t delete: {c.scheduled} scheduled and {c.pendingFeedback} awaiting-feedback interview(s). Reschedule them with another interviewer or cancel them first.
                    </span>
                  );
                }
                if (c && c.total > 0) {
                  return (
                    <span className="mt-2 block rounded-md bg-destructive/15 p-2.5 text-xs text-destructive font-medium border border-destructive/30">
                      Can&apos;t delete: this interviewer has past interviews and feedback that are kept for the record. Deactivate the account instead.
                    </span>
                  );
                }
                return <span className="mt-2 block text-xs text-muted-foreground">They have no interviews, so nothing else is affected.</span>;
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={Boolean(deletingInterviewer?.counts && deletingInterviewer.counts.total > 0) || busyId !== null}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete interviewer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}