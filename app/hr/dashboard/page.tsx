"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowRight, Briefcase, CalendarClock, CheckCircle2, ClipboardCheck, FileClock, Sparkles, Users, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FilterSelect, Initials, PageHeader, Panel, StatCard } from "@/components/ui-kit";
import { useSession } from "@/components/session";
import { useDb, sel } from "@/lib/mock/store";
import { useActivity } from "@/lib/use-activity";
import { DEMO_TODAY, compositeScore, relTime, validateSkills } from "@/lib/mock/logic";
import { isFeedbackDue, isUpcoming } from "@/lib/hr-round";
import { assessmentStats, filterApps, funnel, interviewStats, outcomes, rangeStart, weekly } from "@/lib/mock/analytics";

const tip = { contentStyle: { background: "var(--color-card)", border: "1px solid var(--color-border)", borderRadius: "0.5rem", fontSize: "12px", boxShadow: "var(--shadow-card)" } };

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
  const pendingActions = toScreen + toInvite + toSchedule + ivs.pendingFeedback.length;
  const { items: activity, loading: activityLoading } = useActivity(5);
  // "My" shortcuts: interviews the signed-in HR user hosts (technical and HR)
  const mine = db.interviews.filter((i) => i.hostUserId === user.id);
  const myUpcoming = mine.filter((i) => isUpcoming(i)).length;
  const myFeedback = mine.filter((i) => isFeedbackDue(i)).length;

  const stats = [
    { label: "Total candidates", value: candIds.size, icon: Users, hint: `${apps.length} applications in range` },
    { label: "Active jobs", value: db.jobs.filter((j) => j.status === "Active" && (job === "all" || j.id === job)).length, icon: Briefcase, hint: `${db.jobs.length} jobs total` },
    { label: "Assessment completion", value: `${asm.completionRate}%`, icon: ClipboardCheck, hint: `${asm.submitted}/${asm.invited} submitted` },
    { label: "Upcoming interviews", value: ivs.upcoming.length, icon: CalendarClock, hint: "Scheduled from today" },
    { label: "Pending feedback", value: ivs.pendingFeedback.length, icon: FileClock, hint: "Scorecard due" },
    { label: "Selected", value: out.selected, icon: CheckCircle2, hint: `${out.hired} hired · offers incl.` },
    { label: "Rejected", value: out.rejected, icon: XCircle, hint: "Screening, test or decision" },
    { label: "Assessment pass rate", value: asm.results.length ? `${Math.round((asm.passed / asm.results.length) * 100)}%` : "—", icon: Sparkles, hint: `avg score ${asm.avgScore}%` },
  ];

  return (
    <>
      <PageHeader
        title={`Welcome back, ${user.name.split(" ")[0]}`}
        description={`Hiring pipeline overview as of ${DEMO_TODAY}.`}
        actions={
          <>
            <FilterSelect value={job} onChange={setJob} options={[{ value: "all", label: "All jobs" }, ...db.jobs.map((j) => ({ value: j.id, label: j.title }))]} className="w-48" />
            <div className="flex rounded-lg border border-border bg-card p-0.5" role="group" aria-label="Date range">
              {(["30d", "90d", "all"] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  aria-pressed={range === r}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    range === r ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {r === "all" ? "All time" : r}
                </button>
              ))}
            </div>
          </>
        }
      />

      {/* Action Required Strip */}
      <div className="mb-6 flex flex-col gap-3 rounded-xl border border-border border-l-4 border-l-primary bg-card p-4 shadow-card sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-semibold text-foreground">
            {pendingActions} {pendingActions === 1 ? "action" : "actions"} waiting in pipeline
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {toScreen} to screen · {toInvite} ready for assessment invite · {toSchedule} awaiting interview · {ivs.pendingFeedback.length} feedback due
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Button size="sm" variant="outline" asChild>
            <Link href="/hr/calendar?view=list&assigned=me&status=Scheduled">
              <CalendarClock className="size-3.5" /> My upcoming interviews <span className="rounded bg-muted px-1.5 font-mono text-[11px]">{myUpcoming}</span>
            </Link>
          </Button>
          <Button size="sm" variant={myFeedback ? "default" : "outline"} asChild>
            <Link href="/hr/calendar?view=list&assigned=me&status=Feedback%20Pending">
              <FileClock className="size-3.5" /> My pending feedback <span className={`rounded px-1.5 font-mono text-[11px] ${myFeedback ? "bg-primary-foreground/20" : "bg-muted"}`}>{myFeedback}</span>
            </Link>
          </Button>
          <Button size="sm" variant="outline" asChild>
            <Link href="/hr/screening">Resume screening</Link>
          </Button>
          <Button size="sm" asChild>
            <Link href="/hr/assessments">
              Assessments <ArrowRight className="size-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      {/* KPI Metrics Grid */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {stats.map((s) => (
          <StatCard key={s.label} label={s.label} value={s.value} hint={s.hint} icon={s.icon} />
        ))}
      </div>

      {/* Charts Row */}
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Panel title="Applications per week" className="lg:col-span-2">
          {apps.length ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ left: -20, right: 10, top: 10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="gApps" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.25} />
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

        <Panel title="Hiring funnel">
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

      {/* Rankings & Activity Row */}
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Panel
          title="Top candidate rankings"
          action={<Link href="/hr/rankings" className="text-xs font-medium text-primary hover:underline">View all</Link>}
        >
          {topCandidates.length ? (
            <ol className="divide-y">
              {topCandidates.map(({ app, candidate, role, score }, index) => (
                <li key={app.id}>
                  <Link
                    href={`/hr/candidates/${candidate.id}?app=${app.id}`}
                    className="flex items-center gap-3 py-3 transition-colors first:pt-0 last:pb-0 hover:text-primary"
                  >
                    <span className="w-6 shrink-0 font-mono text-xs text-muted-foreground">#{index + 1}</span>
                    <Initials name={candidate.name} className="size-8 text-xs" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{candidate.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{role.title}</span>
                    </span>
                    <span className="shrink-0 font-mono text-sm font-semibold text-foreground">{score}%</span>
                  </Link>
                </li>
              ))}
            </ol>
          ) : (
            <p className="py-4 text-sm text-muted-foreground">No assessment-passed applicants in this date range.</p>
          )}
          <p className="mt-3 text-[11px] text-muted-foreground">Composite = 30% resume match + 50% assessment + 20% skill confidence.</p>
        </Panel>

        <Panel title="Recent activity" action={<Link href="/hr/audit" className="text-xs font-medium text-primary hover:underline">View all</Link>}>
          {activity.length ? (
            <ul className="divide-y">
              {activity.map((a) => (
                <li key={a.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0 text-sm">
                  <Initials name={a.actor} className="size-7 text-[10px]" />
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
      </div>
    </>
  );
}
