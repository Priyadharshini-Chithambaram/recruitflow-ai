// Derived metrics shared by the HR dashboard and Reports so both always agree.
import { DEMO_TODAY, addDaysISO, pipelineStages } from "./logic";
import type { Application, DbState, Stage } from "./types";

export interface Filters {
  jobId: string; // "all" or job id
  from: string; // ISO date (inclusive)
  to: string; // ISO date (inclusive)
}

export const rangeStart = (range: "30d" | "90d" | "all") => (range === "all" ? "2000-01-01" : addDaysISO(DEMO_TODAY, range === "30d" ? -29 : -89));

export function filterApps(d: DbState, f: Filters) {
  return d.applications.filter((a) => (f.jobId === "all" || a.jobId === f.jobId) && a.appliedAt >= f.from && a.appliedAt <= f.to);
}

export function reached(app: Application, stage: Stage) {
  if (app.history.some((h) => h.stage === stage)) return true;
  if (app.stage === "Rejected") return false;
  return pipelineStages.indexOf(app.stage) >= pipelineStages.indexOf(stage);
}

export const funnel = (apps: Application[]) => pipelineStages.map((s) => ({ stage: s, count: apps.filter((a) => reached(a, s)).length }));

export const byStage = (apps: Application[]) =>
  ([...pipelineStages, "Rejected"] as Stage[]).map((s) => ({ stage: s, count: apps.filter((a) => a.stage === s).length }));

export function weekly(apps: Application[], from: string, to: string) {
  const weeks: { week: string; start: string; applications: number; eligible: number }[] = [];
  let start = from < "2026-07-20" ? "2026-07-20" : from;
  // align to Monday
  const dow = new Date(`${start}T00:00:00`).getDay();
  start = addDaysISO(start, dow === 0 ? -6 : 1 - dow);
  while (start <= to) {
    const end = addDaysISO(start, 6);
    const inWeek = apps.filter((a) => a.appliedAt >= start && a.appliedAt <= end);
    const label = new Date(`${start}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "2-digit" });
    weeks.push({ week: label, start, applications: inWeek.length, eligible: inWeek.filter((a) => a.screening?.decision === "Eligible").length });
    start = addDaysISO(start, 7);
  }
  return weeks;
}

export function assessmentStats(d: DbState, apps: Application[]) {
  const ids = new Set(apps.map((a) => a.id));
  const invs = d.invitations.filter((i) => ids.has(i.applicationId));
  const results = d.results.filter((r) => ids.has(r.applicationId));
  const submitted = invs.filter((i) => i.status === "Completed").length;
  return {
    invited: invs.length,
    submitted,
    completionRate: invs.length ? Math.round((submitted / invs.length) * 100) : 0,
    passed: results.filter((r) => r.passed).length,
    failed: results.filter((r) => !r.passed).length,
    avgScore: results.length ? Math.round(results.reduce((a, r) => a + r.overall, 0) / results.length) : 0,
    results,
  };
}

export function interviewStats(d: DbState, apps: Application[]) {
  const ids = new Set(apps.map((a) => a.id));
  const ivs = d.interviews.filter((i) => ids.has(i.applicationId));
  return {
    all: ivs,
    upcoming: ivs.filter((i) => i.status === "Scheduled" && i.date >= DEMO_TODAY).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
    pendingFeedback: ivs.filter((i) => i.status === "Scheduled" && i.date <= DEMO_TODAY && i.kind === "Technical"),
    completed: ivs.filter((i) => i.status === "Completed"),
    cancelled: ivs.filter((i) => i.status === "Cancelled"),
  };
}

export function outcomes(apps: Application[]) {
  return {
    selected: apps.filter((a) => a.stage === "Offer" || a.stage === "Hired").length,
    hired: apps.filter((a) => a.stage === "Hired").length,
    rejected: apps.filter((a) => a.stage === "Rejected").length,
    active: apps.filter((a) => !["Offer", "Hired", "Rejected"].includes(a.stage)).length,
  };
}

export function sources(d: DbState, apps: Application[]) {
  const counts = new Map<string, number>();
  apps.forEach((a) => {
    const src = d.candidates.find((c) => c.id === a.candidateId)?.source ?? "Unknown";
    counts.set(src, (counts.get(src) ?? 0) + 1);
  });
  return [...counts.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

export function interviewerWorkload(d: DbState) {
  return d.interviewers.map((iv) => {
    const mine = d.interviews.filter((i) => i.interviewerId === iv.id);
    return {
      id: iv.id,
      name: iv.name,
      title: iv.title,
      upcoming: mine.filter((i) => i.status === "Scheduled" && i.date >= DEMO_TODAY).length,
      pending: mine.filter((i) => i.status === "Scheduled" && i.date <= DEMO_TODAY).length,
      completed: mine.filter((i) => i.status === "Completed").length,
      max: iv.maxPerWeek,
    };
  });
}
