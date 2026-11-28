"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, FilterSelect, PageHeader, Panel, StatCard } from "@/components/ui-kit";
import { useDb } from "@/lib/mock/store";
import { DEMO_TODAY } from "@/lib/mock/logic";
import { assessmentStats, filterApps, funnel, interviewStats, interviewerWorkload, outcomes, rangeStart, sources } from "@/lib/mock/analytics";

const colors = ["var(--color-chart-1)", "var(--color-chart-2)", "var(--color-chart-3)", "var(--color-chart-4)", "var(--color-chart-5)"];
const axis = { tick: { fontSize: 11, fill: "var(--color-muted-foreground)" }, axisLine: false, tickLine: false };
const tip = { contentStyle: { borderRadius: 10, border: "1px solid var(--color-border)", background: "var(--color-card)", fontSize: 12 } };
const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export default function ReportsPage() {
  const db = useDb();
  const [jobId, setJobId] = useState("all");
  const [from, setFrom] = useState(rangeStart("90d"));
  const [to, setTo] = useState(DEMO_TODAY);
  const apps = useMemo(() => filterApps(db, { jobId, from, to }), [db, jobId, from, to]);
  const fn = funnel(apps);
  const asm = assessmentStats(db, apps);
  const ivs = interviewStats(db, apps);
  const out = outcomes(apps);
  const src = sources(db, apps);
  const load = interviewerWorkload(db);
  const jobRows = db.jobs
    .map((j) => {
      const ja = apps.filter((a) => a.jobId === j.id);
      const o = outcomes(ja);
      return { id: j.id, title: j.title, status: j.status, applications: ja.length, eligible: ja.filter((a) => a.screening?.decision === "Eligible").length, selected: o.selected, hired: o.hired, rejected: o.rejected };
    })
    .filter((r) => jobId === "all" || r.id === jobId);
  const bands = [
    { band: "<50", count: asm.results.filter((r) => r.overall < 50).length },
    { band: "50–69", count: asm.results.filter((r) => r.overall >= 50 && r.overall < 70).length },
    { band: "70–84", count: asm.results.filter((r) => r.overall >= 70 && r.overall < 85).length },
    { band: "85+", count: asm.results.filter((r) => r.overall >= 85).length },
  ];

  const csv = () => {
    const lines = [
      `TalentFlow report (mock data),${esc(jobId === "all" ? "All jobs" : db.jobs.find((j) => j.id === jobId)?.title)},${from} to ${to}`,
      "",
      "Funnel stage,Reached",
      ...fn.map((f) => `${f.stage},${f.count}`),
      "",
      "Job,Status,Applications,Eligible (>=70%),Selected,Hired,Rejected",
      ...jobRows.map((r) => [r.title, r.status, r.applications, r.eligible, r.selected, r.hired, r.rejected].map(esc).join(",")),
      "",
      "Source,Applications",
      ...src.map((s) => `${esc(s.name)},${s.value}`),
      "",
      `Assessments invited,${asm.invited}`,
      `Assessments submitted,${asm.submitted}`,
      `Completion rate,${asm.completionRate}%`,
      `Passed,${asm.passed}`,
      `Failed,${asm.failed}`,
      `Average score,${asm.avgScore}%`,
      "",
      "Interviewer,Upcoming,Overdue,Completed,Weekly capacity",
      ...load.map((l) => [l.name, l.upcoming, l.pending, l.completed, l.max].map(esc).join(",")),
    ].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([lines], { type: "text/csv" }));
    a.download = `talentflow-report-${from}-to-${to}.csv`;
    a.click();
    toast.success("Report exported as CSV");
  };

  return (
    <>
      <PageHeader
        title="Reports & analytics"
        description="Every figure is derived from the mock store, so it matches the dashboard and the candidate records."
        actions={
          <Button variant="outline" onClick={csv} disabled={!apps.length}>
            <Download className="size-4" /> Export CSV
          </Button>
        }
      />
      <div className="mb-6 flex flex-wrap items-end gap-2 rounded-xl border bg-card p-3">
        <label className="text-xs text-muted-foreground">
          Job
          <FilterSelect value={jobId} onChange={setJobId} options={[{ value: "all", label: "All jobs" }, ...db.jobs.map((j) => ({ value: j.id, label: j.title }))]} className="mt-1 w-52" />
        </label>
        <label className="text-xs text-muted-foreground">
          From
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value || rangeStart("all"))} className="mt-1 w-40" />
        </label>
        <label className="text-xs text-muted-foreground">
          To
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value || DEMO_TODAY)} className="mt-1 w-40" />
        </label>
        <div className="flex gap-1">
          {(["30d", "90d", "all"] as const).map((r) => (
            <Button key={r} size="sm" variant="ghost" onClick={() => (setFrom(rangeStart(r)), setTo(DEMO_TODAY))}>
              {r === "all" ? "All time" : `Last ${r.replace("d", " days")}`}
            </Button>
          ))}
        </div>
        <span className="ml-auto text-xs text-muted-foreground">{apps.length} applications in range</span>
      </div>

      {apps.length === 0 ? (
        <EmptyState text="No applications in this range. Widen the date range or choose another job." />
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Applications" value={apps.length} hint={`${out.active} active`} />
            <StatCard label="Assessment completion" value={`${asm.completionRate}%`} hint={`${asm.submitted}/${asm.invited} submitted · avg ${asm.avgScore}%`} />
            <StatCard label="Interviews" value={ivs.all.length} hint={`${ivs.completed.length} completed · ${ivs.cancelled.length} cancelled`} />
            <StatCard label="Selected / hired" value={`${out.selected} / ${out.hired}`} hint={`${out.rejected} rejected`} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="Recruitment funnel (reached stage)">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={fn} layout="vertical" margin={{ left: 10, right: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
                    <XAxis type="number" {...axis} allowDecimals={false} />
                    <YAxis type="category" dataKey="stage" width={80} {...axis} />
                    <Tooltip {...tip} cursor={{ fill: "var(--color-muted)" }} />
                    <Bar dataKey="count" fill="var(--color-chart-1)" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title="Candidate source">
              <div className="flex h-64 items-center gap-4">
                <ResponsiveContainer width="60%" height="100%">
                  <PieChart>
                    <Pie data={src} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={3}>
                      {src.map((s, i) => (
                        <Cell key={s.name} fill={colors[i % colors.length]} />
                      ))}
                    </Pie>
                    <Tooltip {...tip} />
                  </PieChart>
                </ResponsiveContainer>
                <ul className="space-y-2 text-sm">
                  {src.map((s, i) => (
                    <li key={s.name} className="flex items-center gap-2">
                      <span className="size-2.5 rounded-sm" style={{ background: colors[i % colors.length] }} />
                      {s.name}
                      <span className="font-mono text-muted-foreground">{s.value}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </Panel>
            <Panel title="Assessment performance">
              <div className="mb-3 grid grid-cols-3 gap-2 text-center text-sm">
                <div className="rounded-lg bg-success/10 py-2">
                  <p className="font-mono font-semibold">{asm.passed}</p>Passed
                </div>
                <div className="rounded-lg bg-destructive/10 py-2">
                  <p className="font-mono font-semibold">{asm.failed}</p>Failed
                </div>
                <div className="rounded-lg bg-muted py-2">
                  <p className="font-mono font-semibold">{asm.invited - asm.submitted}</p>Not submitted
                </div>
              </div>
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={bands} margin={{ left: -20, right: 10, top: 5 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                    <XAxis dataKey="band" {...axis} />
                    <YAxis {...axis} allowDecimals={false} />
                    <Tooltip {...tip} cursor={{ fill: "var(--color-muted)" }} />
                    <Bar dataKey="count" radius={[4, 4, 0, 0]}>
                      {bands.map((b, i) => (
                        <Cell key={b.band} fill={i < 2 ? "var(--color-chart-4)" : "var(--color-chart-2)"} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[11px] text-muted-foreground">Score distribution · pass mark 70%</p>
            </Panel>
            <Panel title="Interviewer workload">
              <ul className="space-y-3">
                {load.map((l) => (
                  <li key={l.id}>
                    <div className="mb-1 flex justify-between text-sm">
                      <span>{l.name}</span>
                      <span className="font-mono text-xs text-muted-foreground">
                        {l.upcoming} upcoming · {l.pending} due · {l.completed} done
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-ai" style={{ width: `${Math.min(100, (l.upcoming / Math.max(1, l.max)) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
          <Panel title="Job-wise report & hiring outcomes" className="mt-6">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr>
                    {["Job", "Status", "Applications", "Eligible ≥70%", "Selected", "Hired", "Rejected"].map((h) => (
                      <th key={h} className="py-2 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {jobRows.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 font-medium">{r.title}</td>
                      <td className="text-muted-foreground">{r.status}</td>
                      <td className="font-mono">{r.applications}</td>
                      <td className="font-mono">{r.eligible}</td>
                      <td className="font-mono">{r.selected}</td>
                      <td className="font-mono">{r.hired}</td>
                      <td className="font-mono">{r.rejected}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </>
  );
}
