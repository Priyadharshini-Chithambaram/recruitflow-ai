"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowUpRight, Briefcase, CalendarClock, CheckCircle2, ClipboardCheck, FileClock, Sparkles, Users, XCircle } from "lucide-react";
import { FilterSelect, Initials, Panel, PageHeader, StatCard, StatusBadge } from "@/components/ui-kit";
import { useSession } from "@/components/session";
import { useDb, sel } from "@/lib/mock/store";
import { DEMO_TODAY, relTime } from "@/lib/mock/logic";
import { assessmentStats, byStage, filterApps, funnel, interviewStats, interviewerWorkload, outcomes, rangeStart, weekly } from "@/lib/mock/analytics";

const tip = { contentStyle: { background: "var(--color-card)", border: "1px solid var(--color-border)", borderRadius: "0.75rem", fontSize: "12px" } };

export default function Dashboard() {
  const db = useDb();
  const user = useSession();
  const [job, setJob] = useState("all");
  const [range, setRange] = useState<"30d" | "90d" | "all">("90d");

  const f = { jobId: job, from: rangeStart(range), to: DEMO_TODAY };
  const apps = useMemo(() => filterApps(db, f), [db, job, range]); // eslint-disable-line react-hooks/exhaustive-deps
  const allForJob = useMemo(() => filterApps(db, { ...f, from: "2000-01-01" }), [db, job]); // eslint-disable-line react-hooks/exhaustive-deps
  const candIds = new Set(apps.map((a) => a.candidateId));
  const asm = assessmentStats(db, apps);
  const ivs = interviewStats(db, allForJob);
  const out = outcomes(apps);
  const trend = weekly(apps, f.from, f.to);
  const fun = funnel(apps);
  const stages = byStage(apps);
  const workload = interviewerWorkload(db);

  const toScreen = db.applications.filter((a) => a.stage === "Applied").length;
  const toInvite = db.applications.filter((a) => a.stage === "Assessment" && !db.invitations.some((i) => i.applicationId === a.id && ["Pending", "Sent", "Started"].includes(i.status))).length;
  const toSchedule = db.applications.filter((a) => a.stage === "Technical" && !db.interviews.some((i) => i.applicationId === a.id && i.status !== "Cancelled")).length;
  const activity = db.activity.filter((a) => job === "all" || !a.applicationId || apps.some((x) => x.id === a.applicationId)).slice(0, 7);

  const stats = [
    { label: "Total candidates", value: candIds.size, icon: Users, hint: `${apps.length} applications in range` },
    { label: "Active jobs", value: db.jobs.filter((j) => j.status === "Active" && (job === "all" || j.id === job)).length, icon: Briefcase, hint: `${db.jobs.length} jobs total` },
    { label: "Assessment completion", value: `${asm.completionRate}%`, icon: ClipboardCheck, hint: `${asm.submitted}/${asm.invited} invitations submitted` },
    { label: "Upcoming interviews", value: ivs.upcoming.length, icon: CalendarClock, hint: "Scheduled from today" },
    { label: "Pending feedback", value: ivs.pendingFeedback.length, icon: FileClock, hint: "Interviews held, scorecard due" },
    { label: "Selected", value: out.selected, icon: CheckCircle2, hint: `${out.hired} hired · offers incl.` },
    { label: "Rejected", value: out.rejected, icon: XCircle, hint: "Screening, assessment or decision" },
    { label: "Assessment pass rate", value: asm.results.length ? `${Math.round((asm.passed / asm.results.length) * 100)}%` : "—", icon: Sparkles, hint: `avg score ${asm.avgScore}%` },
  ];

  return (
    <>
      <PageHeader
        title={`Welcome back, ${user.name.split(" ")[0]}`}
        description={`Hiring pipeline as of ${DEMO_TODAY} (demo date). All figures are computed from the shared mock dataset.`}
        actions={
          <>
            <FilterSelect value={job} onChange={setJob} options={[{ value: "all", label: "All jobs" }, ...db.jobs.map((j) => ({ value: j.id, label: j.title }))]} className="w-48" />
            <div className="flex rounded-lg border bg-card p-0.5" role="group" aria-label="Date range">
              {(["30d", "90d", "all"] as const).map((r) => (
                <button key={r} onClick={() => setRange(r)} aria-pressed={range === r} className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${range === r ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                  {r === "all" ? "All time" : r}
                </button>
              ))}
            </div>
          </>
        }
      />

      <div className="relative mb-6 overflow-hidden rounded-2xl bg-hero p-6 text-navy-foreground shadow-glow sm:p-8">
        <div className="absolute inset-0 grid-bg opacity-60" />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-navy-foreground/20 bg-navy-foreground/10 px-3 py-1 text-xs">
              <Sparkles className="size-3" /> Needs your attention
            </span>
            <h2 className="mt-3 text-2xl font-semibold tracking-tight">
              {toScreen + toInvite + toSchedule + ivs.pendingFeedback.length} actions waiting across the pipeline
            </h2>
            <p className="mt-1 text-sm text-navy-foreground/75">
              {toScreen} to screen · {toInvite} eligible without an assessment invite · {toSchedule} passed assessment without an interview · {ivs.pendingFeedback.length} feedback overdue
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/hr/screening" className="inline-flex items-center gap-1.5 rounded-lg bg-navy-foreground/10 px-3 py-2 text-sm font-medium hover:bg-navy-foreground/20">
              Screening <ArrowUpRight className="size-4" />
            </Link>
            <Link href="/hr/pipeline" className="inline-flex items-center gap-1.5 rounded-lg bg-navy-foreground/10 px-3 py-2 text-sm font-medium hover:bg-navy-foreground/20">
              Pipeline <ArrowUpRight className="size-4" />
            </Link>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <StatCard key={s.label} label={s.label} value={s.value} hint={s.hint} icon={s.icon} />
        ))}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Panel title="Applications per week" className="lg:col-span-2">
          {apps.length ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ left: -20, right: 10, top: 10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gApps" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.35} />
                      <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                  <XAxis dataKey="week" tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }} axisLine={false} tickLine={false} />
                  <Tooltip {...tip} />
                  <Area type="monotone" dataKey="applications" stroke="var(--color-primary)" strokeWidth={2} fill="url(#gApps)" name="Applications" />
                  <Area type="monotone" dataKey="eligible" stroke="var(--color-chart-2)" strokeWidth={2} fill="transparent" name="Eligible (≥70%)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-20 text-center text-sm text-muted-foreground">No applications in this range.</p>
          )}
        </Panel>

        <Panel title="Hiring funnel (reached stage)">
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={fun} layout="vertical" margin={{ left: 10, right: 20, top: 10, bottom: 0 }}>
                <XAxis type="number" hide allowDecimals={false} />
                <YAxis dataKey="stage" type="category" tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }} width={80} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: "var(--color-muted)" }} {...tip} />
                <Bar dataKey="count" fill="var(--color-primary)" radius={[0, 4, 4, 0]} name="Applications" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <Panel title="Candidates by current stage" className="mt-6">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
          {stages.map((s) => (
            <Link key={s.stage} href="/hr/pipeline" className="rounded-lg border bg-muted/30 p-3 transition hover:border-primary/40">
              <p className="text-[11px] text-muted-foreground">{s.stage}</p>
              <p className="mt-1 font-mono text-xl font-semibold">{s.count}</p>
            </Link>
          ))}
        </div>
      </Panel>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Panel title="Recent activity" className="lg:col-span-2" action={<Link href="/hr/audit" className="text-xs text-primary hover:underline">View all</Link>}>
          {activity.length ? (
            <ul className="space-y-3">
              {activity.map((a) => (
                <li key={a.id} className="flex items-center gap-3 text-sm">
                  <Initials name={a.actor} className="size-8 text-xs" />
                  <p className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{a.actor}</span> <span className="text-muted-foreground">{a.action.toLowerCase()} ·</span>{" "}
                    {a.candidateId ? (
                      <Link href={`/hr/candidates/${a.candidateId}`} className="hover:text-primary">
                        {a.target}
                      </Link>
                    ) : (
                      a.target
                    )}
                  </p>
                  <span className="shrink-0 font-mono text-xs text-muted-foreground">{relTime(a.at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No activity yet.</p>
          )}
        </Panel>

        <Panel title="Upcoming interviews" action={<Link href="/hr/calendar" className="text-xs text-primary hover:underline">Calendar</Link>}>
          {ivs.upcoming.length ? (
            <ul className="space-y-3">
              {ivs.upcoming.slice(0, 5).map((i) => (
                <li key={i.id} className="text-sm">
                  <div className="flex items-center justify-between">
                    <Link href={`/hr/candidates/${i.candidateId}`} className="font-medium hover:text-primary">
                      {sel.candidateName(db, i.candidateId)}
                    </Link>
                    <span className="font-mono text-xs text-muted-foreground">
                      {i.date.slice(5)} {i.time}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {i.round} · with {i.interviewer}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">No upcoming interviews.</p>
          )}
        </Panel>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel title="Recent final decisions" action={<Link href="/hr/decisions" className="text-xs text-primary hover:underline">Decisions</Link>}>
          <ul className="divide-y text-sm">
            {allForJob
              .filter((a) => a.decision)
              .sort((a, b) => (b.decision?.at ?? "").localeCompare(a.decision?.at ?? ""))
              .slice(0, 5)
              .map((a) => (
                <li key={a.id} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                  <div>
                    <Link href={`/hr/candidates/${a.candidateId}`} className="font-medium hover:text-primary">
                      {sel.candidateName(db, a.candidateId)}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {sel.jobTitle(db, a.jobId)} · {a.decision?.at.slice(0, 10)}
                    </p>
                  </div>
                  <StatusBadge value={a.decision?.outcome ?? ""} />
                </li>
              ))}
            {!allForJob.some((a) => a.decision) && <li className="py-2 text-muted-foreground">No decisions recorded yet.</li>}
          </ul>
        </Panel>

        <Panel title="Interviewer workload (upcoming vs weekly capacity)">
          <ul className="divide-y text-sm">
            {workload.map((p) => (
              <li key={p.id} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                <div>
                  <p className="font-medium">{p.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.title} · {p.pending} feedback due
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-ai" style={{ width: `${Math.min(100, (p.upcoming / p.max) * 100)}%` }} />
                  </div>
                  <span className="font-mono text-xs text-muted-foreground">
                    {p.upcoming}/{p.max}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </>
  );
}
