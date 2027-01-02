"use client";

import { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api-client";
import { ArrowLeft, Briefcase, ClipboardCheck, GraduationCap, MapPin, Pencil, Power, PowerOff, Trash2, UserPlus, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ConfirmDialog, EmptyState, Initials, MatchScore, Panel, StatusBadge } from "@/components/ui-kit";
import { AssessmentFormDialog } from "@/components/assessment-form";
import { approvalLabel, JobApprovalPanel } from "@/components/job-approval";
import { jobActions, sel, useDb } from "@/lib/mock/store";
import { pipelineStages } from "@/lib/mock/logic";

export default function JobDetailPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = use(params);
  const db = useDb();
  const router = useRouter();
  const [asmOpen, setAsmOpen] = useState(false);
  const [delOpen, setDelOpen] = useState(false);
  const job = sel.job(db, jobId);
  if (!job)
    return (
      <EmptyState
        text="Job not found — it may have been deleted."
        action={
          <Button asChild variant="outline">
            <Link href="/hr/jobs">Back to jobs</Link>
          </Button>
        }
      />
    );

  const apps = sel.appsForJob(db, job.id).sort((a, b) => b.match - a.match);
  const asms = db.assessments.filter((a) => a.jobId === job.id);
  const stageCounts = pipelineStages.map((s) => [s, apps.filter((a) => a.stage === s).length] as const);

  return (
    <>
      <Link href="/hr/jobs" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All jobs
      </Link>
      <div className="mb-6 flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="grid size-12 place-items-center rounded-xl bg-ai shadow-glow">
          <Briefcase className="size-5 text-primary-foreground" />
        </div>
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{job.title}</h1>
            <StatusBadge value={job.status} />
            {job.approvalStatus !== "Approved" && <StatusBadge value={approvalLabel(job.approvalStatus)} />}
            <span className="font-mono text-xs text-muted-foreground">{job.id}</span>
          </div>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5" />
              {job.location}
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="size-3.5" />
              {job.vacancies} vacancies
            </span>
            <span className="inline-flex items-center gap-1">
              <Wallet className="size-3.5" />
              {job.salary}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link href={`/hr/jobs/${job.id}/edit`}>
              <Pencil className="size-4" /> Edit
            </Link>
          </Button>
          {job.status === "Active" ? (
            <Button variant="outline" onClick={() => jobActions.setStatus(job.id, "Closed").then(() => toast("Job deactivated"), (e) => toast.error(errorMessage(e)))}>
              <PowerOff className="size-4" /> Deactivate
            </Button>
          ) : job.approvalStatus === "Approved" ? (
            <Button variant="outline" onClick={() => jobActions.setStatus(job.id, "Active").then(() => toast.success("Job activated"), (e) => toast.error(errorMessage(e)))}>
              <Power className="size-4" /> Activate
            </Button>
          ) : null}
          <Button variant="outline" onClick={() => setDelOpen(true)} aria-label="Delete job">
            <Trash2 className="size-4 text-destructive" />
          </Button>
          {job.status === "Active" ? (
            <Button asChild>
              <Link href={`/hr/candidates/create?job=${job.id}`}>
                <UserPlus className="size-4" /> Add candidate
              </Link>
            </Button>
          ) : (
            <Button disabled title={job.approvalStatus === "Approved" ? "Activate the job to add candidates" : "The job must be approved and active to add candidates"}>
              <UserPlus className="size-4" /> Add candidate
            </Button>
          )}
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="mb-4 w-full justify-start overflow-x-auto sm:w-auto">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="candidates">Applicants ({apps.length})</TabsTrigger>
          <TabsTrigger value="assessment">Assessment ({asms.length})</TabsTrigger>
          <TabsTrigger value="workflow">Workflow</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6">
          <JobApprovalPanel job={job} />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              ["Applicants", apps.length],
              ["Active in pipeline", apps.filter((a) => !["Rejected", "Hired"].includes(a.stage)).length],
              ["Experience", job.experience],
              ["Type", job.type],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border bg-card p-4 shadow-card">
                <p className="text-xs text-muted-foreground">{k}</p>
                <p className="mt-2 text-xl font-semibold">{v}</p>
              </div>
            ))}
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Description">
              <p className="text-sm">{job.summary}</p>
              {job.responsibilities.length > 0 && (
                <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                  {job.responsibilities.map((r) => (
                    <li key={r}>{r}</li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="Requirements">
              <div className="space-y-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Required skills</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {job.skills.map((s) => (
                      <span key={s} className="rounded bg-accent px-1.5 py-0.5 text-xs text-accent-foreground">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
                {job.optionalSkills.length > 0 && (
                  <div>
                    <p className="text-xs text-muted-foreground">Nice to have</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {job.optionalSkills.map((s) => (
                        <span key={s} className="rounded border px-1.5 py-0.5 text-xs">
                          {s}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                <p className="flex items-center gap-2">
                  <GraduationCap className="size-4 text-muted-foreground" /> {job.education}
                </p>
                <p className="flex items-center gap-2">
                  <ClipboardCheck className="size-4 text-muted-foreground" /> Assessment categories: {job.assessmentCategories.join(", ")}
                </p>
              </div>
            </Panel>
          </div>
          <Panel title="Applicants by stage">
            <div className="grid grid-cols-4 gap-2 lg:grid-cols-8">
              {[...stageCounts, ["Rejected", apps.filter((a) => a.stage === "Rejected").length] as const].map(([s, n]) => (
                <div key={s} className="rounded-lg bg-muted/40 p-2 text-center">
                  <p className="font-mono text-lg font-semibold">{n}</p>
                  <p className="text-[10px] text-muted-foreground">{s}</p>
                </div>
              ))}
            </div>
          </Panel>
        </TabsContent>

        <TabsContent value="candidates">
          <Panel>
            {apps.length ? (
              <ul className="divide-y">
                {apps.map((a) => {
                  const c = sel.candidate(db, a.candidateId);
                  if (!c) return null;
                  return (
                    <li key={a.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex items-center gap-3">
                        <Initials name={c.name} />
                        <div>
                          <Link href={`/hr/candidates/${c.id}`} className="font-medium hover:text-primary">
                            {c.name}
                          </Link>
                          <p className="text-xs text-muted-foreground">
                            {c.designation} · {c.experience}y exp · applied {a.appliedAt}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {a.screening ? <MatchScore value={a.match} /> : <span className="text-xs text-muted-foreground">Not screened</span>}
                        <StatusBadge value={a.stage} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <EmptyState text="No applicants for this job yet." />
            )}
          </Panel>
        </TabsContent>

        <TabsContent value="assessment">
          <Panel title="Assessments for this job" action={<Button size="sm" onClick={() => setAsmOpen(true)}>Create assessment</Button>}>
            {asms.length ? (
              <ul className="divide-y">
                {asms.map((a) => (
                  <li key={a.id} className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
                    <div>
                      <Link href={`/hr/assessments/${a.id}`} className="font-medium hover:text-primary">
                        {a.name}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {a.questionCount} questions · {a.duration} min · pass {a.passScore}% · {a.categories.join(", ")}
                      </p>
                    </div>
                    <StatusBadge value={a.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState text="No assessment yet. Generate one from this job's description." />
            )}
          </Panel>
        </TabsContent>

        <TabsContent value="workflow">
          <Panel>
            <ol className="relative space-y-4 before:absolute before:inset-y-2 before:left-[13px] before:w-px before:bg-border">
              {job.workflow.map((w, i) => (
                <li key={i} className="relative flex items-center gap-3">
                  <span className="relative grid size-7 place-items-center rounded-full bg-ai font-mono text-[11px] text-primary-foreground">{i + 1}</span>
                  <span className="text-sm font-medium">{w.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {w.type} · {w.mandatory ? "Required" : "Optional"}
                    {w.pass ? ` · pass ${w.pass}` : ""}
                  </span>
                </li>
              ))}
            </ol>
          </Panel>
        </TabsContent>
      </Tabs>

      <AssessmentFormDialog open={asmOpen} onOpenChange={setAsmOpen} defaultJobId={job.id} onSaved={(a) => a && router.push(`/hr/assessments/${a.id}`)} />
      <ConfirmDialog
        open={delOpen}
        onOpenChange={setDelOpen}
        title={apps.length ? "This job can't be deleted" : `Delete ${job.title}?`}
        description={apps.length ? `${apps.length} application(s) reference this job. Deactivate or archive it instead.` : "This permanently removes the job and its assessments from the demo data."}
        confirmLabel={apps.length ? "Archive instead" : "Delete job"}
        destructive={!apps.length}
        onConfirm={async () => {
          if (apps.length) {
            await jobActions.setStatus(job.id, "Archived").then(() => toast("Job archived"), (e) => toast.error(errorMessage(e)));
            return;
          }
          const r = await jobActions.remove(job.id);
          if (r.ok) {
            toast.success("Job deleted");
            router.push("/hr/jobs");
          } else toast.error(r.error);
        }}
      />
    </>
  );
}
