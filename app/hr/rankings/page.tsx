"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { AlertTriangle, Scale } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, FilterSelect, Initials, PageHeader, ScorePill, SimBadge, StatusBadge } from "@/components/ui-kit";
import { sel, useDb } from "@/lib/mock/store";
import { ASSESSMENT_PASS, SCREENING_THRESHOLD, SKILL_CONFIDENCE_THRESHOLD, compositeScore, validateSkills } from "@/lib/mock/logic";

export default function RankingsPage() {
  const db = useDb();
  const jobsWithResults = db.jobs.filter((j) => db.results.some((r) => db.applications.find((a) => a.id === r.applicationId)?.jobId === j.id));
  const [jobId, setJobId] = useState(jobsWithResults[0]?.id ?? db.jobs[0]?.id ?? "");
  const [flagOnly, setFlagOnly] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);
  const job = sel.job(db, jobId);

  const rows = useMemo(() => {
    if (!job) return [];
    return sel
      .appsForJob(db, job.id)
      .map((a) => {
        const c = sel.candidate(db, a.candidateId);
        const r = sel.resultFor(db, a.id);
        if (!c || !r) return null;
        const sv = validateSkills(c, job, r);
        return { app: a, c, r, sv, composite: compositeScore(a.match, r.overall, sv.overall) };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x))
      .sort((a, b) => b.composite - a.composite);
  }, [db, job]);
  const shown = rows.filter((r) => !flagOnly || r.sv.flagged.length);
  const cmp = rows.filter((r) => picked.includes(r.app.id));

  return (
    <>
      <PageHeader
        title="Skill validation & ranking"
        description={`Confidence compares resume claims with assessment evidence. Below ${SKILL_CONFIDENCE_THRESHOLD}% raises a "potential exaggeration" flag — flags never auto-reject.`}
        actions={
          <>
            <FilterSelect value={jobId} onChange={(v) => (setJobId(v), setPicked([]))} options={db.jobs.map((j) => ({ value: j.id, label: j.title }))} className="w-52" />
            <Button variant="outline" disabled={picked.length < 2} onClick={() => setCompare(true)} title={picked.length < 2 ? "Select 2–3 candidates to compare" : undefined}>
              <Scale className="size-4" /> Compare ({picked.length})
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <label className="flex items-center gap-1.5">
          <Checkbox checked={flagOnly} onCheckedChange={(v) => setFlagOnly(Boolean(v))} /> Flagged only
        </label>
        <span>Composite = 30% resume match + 50% assessment + 20% skill confidence</span>
        <SimBadge />
      </div>
      {shown.length === 0 ? (
        <EmptyState text={rows.length ? "No flagged candidates for this job." : "No assessment results for this job yet."} />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card shadow-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="w-10 px-3 py-3" />
                  <th className="px-3 py-3 font-medium">Rank</th>
                  <th className="px-3 py-3 font-medium">Candidate</th>
                  <th className="px-3 py-3 font-medium">Resume match</th>
                  <th className="px-3 py-3 font-medium">Assessment</th>
                  <th className="px-3 py-3 font-medium">Skill confidence</th>
                  <th className="px-3 py-3 font-medium">Composite</th>
                  <th className="px-3 py-3 font-medium">Flags</th>
                  <th className="px-3 py-3 font-medium">Stage</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {shown.map((row) => (
                  <tr key={row.app.id} className="hover:bg-muted/40">
                    <td className="px-3 py-3">
                      <Checkbox
                        aria-label={`Compare ${row.c.name}`}
                        checked={picked.includes(row.app.id)}
                        disabled={!picked.includes(row.app.id) && picked.length >= 3}
                        onCheckedChange={(v) => setPicked(v ? [...picked, row.app.id] : picked.filter((x) => x !== row.app.id))}
                      />
                    </td>
                    <td className="px-3 py-3 font-mono text-muted-foreground">#{rows.indexOf(row) + 1}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-2.5">
                        <Initials name={row.c.name} className="size-7 text-[10px]" />
                        <Link href={`/hr/candidates/${row.c.id}?app=${row.app.id}`} className="font-medium hover:text-primary">
                          {row.c.name}
                        </Link>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <ScorePill value={row.app.match} threshold={SCREENING_THRESHOLD} />
                    </td>
                    <td className="px-3 py-3">
                      <ScorePill value={row.r.overall} threshold={ASSESSMENT_PASS} />
                    </td>
                    <td className="px-3 py-3">
                      <ScorePill value={row.sv.overall} threshold={SKILL_CONFIDENCE_THRESHOLD} />
                    </td>
                    <td className="px-3 py-3 font-mono text-base font-semibold">{row.composite}</td>
                    <td className="px-3 py-3">
                      {row.sv.flagged.length ? (
                        <span className="inline-flex items-center gap-1 text-xs text-warning-foreground">
                          <AlertTriangle className="size-3.5 text-warning" /> {row.sv.flagged.join(", ")}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <StatusBadge value={row.app.stage} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Dialog open={compare} onOpenChange={setCompare}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Candidate comparison · {job?.title}</DialogTitle>
            <DialogDescription>Side-by-side scores and per-skill confidence.</DialogDescription>
          </DialogHeader>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left">
                  <th className="py-2 text-xs text-muted-foreground">Metric</th>
                  {cmp.map((r) => (
                    <th key={r.app.id} className="py-2 font-semibold">
                      {r.c.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {[
                  ["Composite", (r: (typeof cmp)[number]) => r.composite],
                  ["Resume match", (r: (typeof cmp)[number]) => `${r.app.match}%`],
                  ["Assessment", (r: (typeof cmp)[number]) => `${r.r.overall}%`],
                  ["Skill confidence", (r: (typeof cmp)[number]) => `${r.sv.overall}%`],
                  ["Experience", (r: (typeof cmp)[number]) => `${r.c.experience} yrs`],
                  ...r0(cmp).map((s) => [s, (r: (typeof cmp)[number]) => {
                    const row = r.sv.rows.find((x) => x.skill === s);
                    return row ? `${row.confidence}%${row.flag ? " ⚠" : ""}` : "—";
                  }] as const),
                ].map(([label, fn]) => (
                  <tr key={label as string}>
                    <td className="py-2 text-xs text-muted-foreground">{label as string}</td>
                    {cmp.map((r) => (
                      <td key={r.app.id} className="py-2 font-mono">
                        {(fn as (r: (typeof cmp)[number]) => string | number)(r)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-[11px] text-muted-foreground">⚠ = confidence below {SKILL_CONFIDENCE_THRESHOLD}% (flag for interview probing, not a rejection).</p>
        </DialogContent>
      </Dialog>
    </>
  );
}

const r0 = (cmp: { sv: { rows: { skill: string }[] } }[]) => [...new Set(cmp.flatMap((r) => r.sv.rows.map((x) => x.skill)))];
