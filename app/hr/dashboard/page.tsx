"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowUpRight, Briefcase, CalendarClock, CheckCircle2, ClipboardCheck, FileClock, Sparkles, Users, XCircle } from "lucide-react";
import { FilterSelect, Initials, Panel, PageHeader, StatCard } from "@/components/ui-kit";
import { useSession } from "@/components/session";
import { useDb, sel } from "@/lib/mock/store";
import { useActivity } from "@/lib/use-activity";
import { DEMO_TODAY, compositeScore, relTime, validateSkills } from "@/lib/mock/logic";
import { assessmentStats, filterApps, funnel, interviewStats, outcomes, rangeStart, weekly } from "@/lib/mock/analytics";

const tip = { contentStyle: { background: "var(--color-card)", border: "1px solid var(--color-border)", borderRadius: "0.75rem", fontSize: "12px" } };

export default function Dashboard() {
  const db = useDb();
  const user = useSession();
  const [job, setJob] = useState("all");
  const [range, setRange] = useState<"30d" | "90d" | "all">("90d");

  const f = { jobId: job, from: rangeStart(range), to: DEMO_TODAY };
  const apps = useMemo(() => filterApps(db, f), [db, job, range]); // eslint-disable-line react-hooks/exhaustive-deps
  const allForJob = useMemo(() => filterApps(db, { ...f, from: "2000-01-01" }), [db, job]); // eslint-disable-line react-hooks/exhaustive-deps
  const topCandidates = useMemo(
    () =>
      apps
        .flatMap((app) => {
          const candidate = db.candidates.find((c) => c.id === app.candidateId);
          const role = db.jobs.find((j) => j.id === app.jobId);
          const result = sel.resultFor(db, app.id);
          if (!candidate || !role || !result?.passed || app.stage === "Rejected") return [];
          const skillConfidence = validateSkills(candidate, role, result).overall;
          return [{ app, candidate, role, score: compositeScore(app.match, result.overall, skillConfidence) }];
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 5),
    [apps, db]
  );
  const candIds = new Set(apps.map((a) => a.candidateId));
  const asm = assessmentStats(db, apps);
  const ivs = interviewStats(db, allForJob);
  const out = outcomes(apps);
  const trend = weekly(apps, f.from, f.to);
  const fun = funnel(apps);

  const toScreen = db.applications.filter((a) => a.stage === "Applied").length;
  const toInvite = db.applications.filter((a) => a.stage === "Assessment" && !db.invitations.some((i) => i.applicationId === a.id && ["Pending", "Sent", "Started"].includes(i.status))).length;
  const toSchedule = db.applications.filter((a) => a.stage === "Technical" && !db.interviews.some((i) => i.applicationId === a.id && i.status !== "Cancelled")).length;
  const { items: activity, loading: activityLoading } = useActivity(5);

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
        description={`Hiring pipeline as of ${DEMO_TODAY}.`}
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
            {/* <Link href="/hr/pipeline" className="inline-flex items-center gap-1.5 rounded-lg bg-navy-foreground/10 px-3 py-2 text-sm font-medium hover:bg-navy-foreground/20">
              Pipeline <ArrowUpRight className="size-4" />
            </Link> */}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <StatCard key={s.label} label={s.label} value={s.value} hint={s.hint} icon={s.icon} />
        ))}
      </div>

      <Panel
        title="Top candidate rankings"
        className="mt-6"
        action={<Link href="/hr/rankings" className="text-xs text-primary hover:underline">View all</Link>}
      >
        {topCandidates.length ? (
          <ol className="divide-y">
            {topCandidates.map(({ app, candidate, role, score }, index) => (
              <li key={app.id}>
                <Link
                  href={`/hr/candidates/${candidate.id}?app=${app.id}`}
                  className="flex items-center gap-3 py-3 first:pt-0 last:pb-0 hover:text-primary"
                >
                  <span className="w-6 shrink-0 font-mono text-xs text-muted-foreground">#{index + 1}</span>
                  <Initials name={candidate.name} className="size-8 text-xs" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{candidate.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">{role.title}</span>
                  </span>
                  <span className="shrink-0 font-mono text-sm font-semibold">{score}%</span>
                </Link>
              </li>
            ))}
          </ol>
        ) : (
          <p className="py-4 text-sm text-muted-foreground">No assessment-passed applicants in this date range.</p>
        )}
        <p className="mt-3 text-[11px] text-muted-foreground">Composite scores are simulated: 30% resume match + 50% assessment + 20% skill confidence.</p>
      </Panel>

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
          {apps.length ? (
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
          ) : (
            <p className="py-20 text-center text-sm text-muted-foreground">No candidates have applied yet.</p>
          )}
        </Panel>
      </div>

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
            <p className="text-sm text-muted-foreground">{activityLoading ? "Loading activity…" : "No activity yet."}</p>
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

    </>
  );
}
