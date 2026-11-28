"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Eye, MoreHorizontal, Plus, Search, Sparkles, Trash2, Upload } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ConfirmDialog, EmptyState, FilterSelect, Initials, MatchScore, opts, PageHeader, Pager, StatusBadge } from "@/components/ui-kit";
import { api, errorMessage } from "@/lib/api-client";
import { SOURCES } from "@/lib/validation/candidate";
import { candidateActions, sel, useDb } from "@/lib/mock/store";
import { allStages } from "@/lib/mock/logic";
import type { Candidate } from "@/lib/mock/types";

type Row = Candidate & { applicationCount: number };
type ListResponse = { items: Row[]; total: number; totalAll: number; page: number; pageSize: number };
const PAGE_SIZE = 12;

export default function CandidatesPage() {
  const db = useDb();
  const [q, setQ] = useState("");
  const [dq, setDq] = useState("");
  const [job, setJob] = useState("all");
  const [stage, setStage] = useState("all");
  const [source, setSource] = useState("all");
  const [sort, setSort] = useState("match");
  const [page, setPage] = useState(1);
  const [toDelete, setToDelete] = useState<Candidate | null>(null);
  const [data, setData] = useState<ListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDq(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [dq, job, stage, source, sort]);

  // Search, filters, sort and pagination run in PostgreSQL. Refetches when the store's candidate
  // data changes (after any create / edit / delete / stage change).
  useEffect(() => {
    const ctl = new AbortController();
    const params = new URLSearchParams({ q: dq, sort, page: String(page), pageSize: String(PAGE_SIZE) });
    if (job !== "all") params.set("jobId", job);
    if (stage !== "all") params.set("stage", stage);
    if (source !== "all") params.set("source", source);
    setLoading(true);
    setError(null);
    api<ListResponse>(`/api/candidates?${params}`, { signal: ctl.signal })
      .then((r) => setData(r))
      .catch((e) => {
        if (!ctl.signal.aborted) setError(errorMessage(e));
      })
      .finally(() => {
        if (!ctl.signal.aborted) setLoading(false);
      });
    return () => ctl.abort();
  }, [dq, job, stage, source, sort, page, reload, db.candidates, db.applications]);

  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  const paged = { page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), setPage, total, pageSize: PAGE_SIZE };

  return (
    <>
      <PageHeader
        title="Candidates"
        description={data ? `${total} of ${data.totalAll} candidates match · ${db.applications.length} applications` : "Loading candidates…"}
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/hr/candidates/upload">
                <Upload className="size-4" /> Bulk upload
              </Link>
            </Button>
            <Button asChild>
              <Link href="/hr/candidates/create">
                <Plus className="size-4" /> Add candidate
              </Link>
            </Button>
          </>
        }
      />
      <div className="mb-4 flex flex-col gap-2 lg:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email, title or skill" className="bg-card pl-9" aria-label="Search candidates" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:flex">
          <FilterSelect value={job} onChange={setJob} options={[{ value: "all", label: "All jobs" }, ...db.jobs.map((j) => ({ value: j.id, label: j.title }))]} className="lg:w-48" />
          <FilterSelect value={stage} onChange={setStage} options={opts("All stages", allStages)} className="lg:w-36" />
          <FilterSelect value={source} onChange={setSource} options={opts("All sources", [...SOURCES])} className="lg:w-36" />
          <FilterSelect
            value={sort}
            onChange={setSort}
            options={[
              { value: "match", label: "Best match" },
              { value: "new", label: "Newest" },
              { value: "exp", label: "Most experience" },
              { value: "az", label: "Name A–Z" },
            ]}
            className="lg:w-36"
          />
        </div>
      </div>

      {error ? (
        <EmptyState
          text={`Couldn't load candidates: ${error}`}
          action={
            <Button size="sm" variant="outline" onClick={() => setReload((n) => n + 1)}>
              Retry
            </Button>
          }
        />
      ) : loading && !data ? (
        <div className="space-y-2" role="status" aria-label="Loading candidates">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-14 animate-pulse rounded-lg bg-muted" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <EmptyState text={total === 0 && data?.totalAll === 0 ? "No candidates yet — add your first candidate." : "No candidates match your filters."} />
      ) : (
        <div className={`overflow-hidden rounded-xl border bg-card shadow-card transition-opacity ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Candidate</th>
                  <th className="px-4 py-3 font-medium">Primary application</th>
                  <th className="px-4 py-3 font-medium">Experience</th>
                  <th className="px-4 py-3 font-medium">
                    <span className="inline-flex items-center gap-1">
                      <Sparkles className="size-3 text-primary" /> Resume match
                    </span>
                  </th>
                  <th className="px-4 py-3 font-medium">Stage</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Added</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y">
                {rows.map((c) => {
                  const appCount = c.applicationCount;
                  return (
                    <tr key={c.id} className="hover:bg-muted/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <Initials name={c.name} />
                          <div>
                            <div className="flex items-center gap-1.5">
                              <Link href={`/hr/candidates/${c.id}`} className="font-medium hover:text-primary">
                                {c.name}
                              </Link>
                              {!c.verifiedByHr && <span className="rounded border border-warning/30 bg-warning/15 px-1.5 text-[9px] font-medium">Unverified</span>}
                            </div>
                            <p className="text-xs text-muted-foreground">{c.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {sel.jobTitle(db, c.jobId)}
                        {appCount > 1 && <span className="ml-1.5 rounded bg-accent px-1.5 py-0.5 text-[10px] text-accent-foreground">+{appCount - 1} more</span>}
                      </td>
                      <td className="px-4 py-3 font-mono">{c.experience} yrs</td>
                      <td className="px-4 py-3">{c.match ? <MatchScore value={c.match} /> : <span className="text-xs text-muted-foreground">Not screened</span>}</td>
                      <td className="px-4 py-3 text-muted-foreground">{c.stage}</td>
                      <td className="px-4 py-3">
                        <StatusBadge value={c.status} />
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{c.addedAt}</td>
                      <td className="px-2 py-3 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Actions for ${c.name}`}>
                              <MoreHorizontal className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem asChild>
                              <Link href={`/hr/candidates/${c.id}`}>
                                <Eye className="size-4" /> View profile
                              </Link>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setToDelete(c)}>
                              <Trash2 className="size-4" /> Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Pager {...paged} />

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={`Delete ${toDelete?.name}?`}
        description="Permanently removes the candidate with all applications, history, assessment results, interviews and feedback. Not allowed once an offer or hire exists. This cannot be undone."
        confirmLabel="Delete candidate"
        destructive
        onConfirm={async () => {
          if (!toDelete) return;
          const target = toDelete;
          setToDelete(null);
          const r = await candidateActions.remove(target.id);
          if (!r.ok) return toast.error(r.error);
          toast.success(`${target.name} deleted`);
        }}
      />
    </>
  );
}
