"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { errorMessage } from "@/lib/api-client";
import { Archive, Copy, Eye, MoreHorizontal, Pencil, Plus, Power, PowerOff, Search, Trash2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { approvalLabel } from "@/components/job-approval";
import { ConfirmDialog, EmptyState, FilterSelect, opts, PageHeader, Pager, StatusBadge, usePaged } from "@/components/ui-kit";
import { jobActions, useDb } from "@/lib/mock/store";
import type { Job } from "@/lib/mock/types";

export default function JobsPage() {
  const db = useDb();
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("all");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState("new");
  const [toDelete, setToDelete] = useState<Job | null>(null);

  const count = (id: string) => db.applications.filter((a) => a.jobId === id).length;
  const active = (id: string) => db.applications.filter((a) => a.jobId === id && !["Rejected", "Hired"].includes(a.stage)).length;
  const depts = [...new Set(db.jobs.map((j) => j.department))];

  const rows = useMemo(
    () =>
      db.jobs
        .filter((j) => (j.title + j.id + j.skills.join(" ")).toLowerCase().includes(q.toLowerCase()))
        .filter((j) => dept === "all" || j.department === dept)
        .filter((j) => status === "all" || j.status === status)
        .sort((a, b) =>
          sort === "new" ? b.createdAt.localeCompare(a.createdAt) : sort === "old" ? a.createdAt.localeCompare(b.createdAt) : sort === "apps" ? count(b.id) - count(a.id) : a.title.localeCompare(b.title)
        ),
    [db, q, dept, status, sort] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const paged = usePaged(rows, 10);

  const Actions = ({ j }: { j: Job }) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={`Actions for ${j.title}`}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <Link href={`/hr/jobs/${j.id}`}>
            <Eye className="size-4" /> View details
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href={`/hr/jobs/${j.id}/edit`}>
            <Pencil className="size-4" /> Edit
          </Link>
        </DropdownMenuItem>
        {j.status === "Active" ? (
          <DropdownMenuItem onClick={() => jobActions.setStatus(j.id, "Closed").then(() => toast(`${j.title} deactivated`), (e) => toast.error(errorMessage(e)))}>
            <PowerOff className="size-4" /> Deactivate (close)
          </DropdownMenuItem>
        ) : j.approvalStatus === "Approved" ? (
          <DropdownMenuItem onClick={() => jobActions.setStatus(j.id, "Active").then(() => toast.success(`${j.title} activated`), (e) => toast.error(errorMessage(e)))}>
            <Power className="size-4" /> Activate
          </DropdownMenuItem>
        ) : (
          // a job goes live only after approval: submit it from the job page
          <DropdownMenuItem asChild>
            <Link href={`/hr/jobs/${j.id}`}>
              <Send className="size-4" /> {j.approvalStatus === "Pending" ? "View approval" : "Submit for approval"}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem
          onClick={() => jobActions.duplicate(j.id).then((c) => toast.success(`Duplicated as draft ${c.id}`), (e) => toast.error(errorMessage(e)))}
        >
          <Copy className="size-4" /> Duplicate
        </DropdownMenuItem>
        {j.status !== "Archived" && (
          <DropdownMenuItem onClick={() => jobActions.setStatus(j.id, "Archived").then(() => toast("Job archived"), (e) => toast.error(errorMessage(e)))}>
            <Archive className="size-4" /> Archive
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setToDelete(j)}>
          <Trash2 className="size-4" /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const delCount = toDelete ? count(toDelete.id) : 0;

  return (
    <>
      <PageHeader
        title="Jobs"
        description={`${rows.length} roles · ${db.jobs.filter((j) => j.status === "Active").length} actively hiring`}
        actions={
          <Button asChild>
            <Link href="/hr/jobs/create">
              <Plus className="size-4" /> Create job
            </Link>
          </Button>
        }
      />

      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by title, ID or skill" className="bg-card pl-9" aria-label="Search jobs" />
        </div>
        <div className="grid grid-cols-3 gap-2 sm:flex">
          <FilterSelect value={dept} onChange={setDept} options={opts("All departments", depts)} className="sm:w-40" />
          <FilterSelect value={status} onChange={setStatus} options={opts("All status", ["Active", "Draft", "Closed", "Archived"])} className="sm:w-36" />
          <FilterSelect
            value={sort}
            onChange={setSort}
            options={[
              { value: "new", label: "Newest first" },
              { value: "old", label: "Oldest first" },
              { value: "apps", label: "Most applicants" },
              { value: "az", label: "Title A–Z" },
            ]}
            className="sm:w-40"
          />
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState text={db.jobs.length ? "No jobs match your filters." : "No jobs yet."} action={<Button asChild size="sm"><Link href="/hr/jobs/create">Create a job</Link></Button>} />
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-xl border bg-card shadow-card md:block">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                  <tr>
                    {["Job title", "Department", "Location", "Experience", "Vacancies", "Applicants", "Status", "Created", ""].map((h) => (
                      <th key={h} className="px-4 py-3 font-medium">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {paged.slice.map((j) => (
                    <tr key={j.id} className="transition-colors hover:bg-muted/40">
                      <td className="px-4 py-3">
                        <Link href={`/hr/jobs/${j.id}`} className="font-medium hover:text-primary">
                          {j.title}
                        </Link>
                        <p className="font-mono text-[11px] text-muted-foreground">{j.id}</p>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{j.department}</td>
                      <td className="px-4 py-3 text-muted-foreground">{j.location}</td>
                      <td className="px-4 py-3 text-muted-foreground">{j.experience}</td>
                      <td className="px-4 py-3 font-mono">{j.vacancies}</td>
                      <td className="px-4 py-3 font-mono">
                        {count(j.id)} <span className="text-xs text-muted-foreground">({active(j.id)} active)</span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          <StatusBadge value={j.status} />
                          {j.approvalStatus !== "Approved" && <StatusBadge value={approvalLabel(j.approvalStatus)} />}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{j.createdAt}</td>
                      <td className="px-2 py-3 text-right">
                        <Actions j={j} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="space-y-3 md:hidden">
            {paged.slice.map((j) => (
              <div key={j.id} className="rounded-xl border bg-card p-4 shadow-card">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link href={`/hr/jobs/${j.id}`} className="font-medium">
                      {j.title}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {j.department} · {j.location}
                    </p>
                  </div>
                  <Actions j={j} />
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <span className="flex flex-wrap gap-1">
                    <StatusBadge value={j.status} />
                    {j.approvalStatus !== "Approved" && <StatusBadge value={approvalLabel(j.approvalStatus)} />}
                  </span>
                  <span className="text-xs text-muted-foreground">{count(j.id)} applicants</span>
                </div>
              </div>
            ))}
          </div>
          <Pager {...paged} />
        </>
      )}

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={delCount ? "This job can't be deleted" : `Delete ${toDelete?.title}?`}
        description={
          delCount
            ? `${delCount} application(s) reference this job. Deleting it would orphan candidate history — deactivate or archive it instead.`
            : "The job and its generated assessment will be permanently removed from the demo data."
        }
        confirmLabel={delCount ? "Archive instead" : "Delete job"}
        destructive={!delCount}
        onConfirm={async () => {
          if (!toDelete) return;
          const target = toDelete;
          setToDelete(null);
          if (delCount) {
            await jobActions.setStatus(target.id, "Archived").then(() => toast("Job archived"), (e) => toast.error(errorMessage(e)));
          } else {
            const r = await jobActions.remove(target.id);
            if (r.ok) toast.success("Job deleted");
            else toast.error(r.error);
          }
        }}
      />
    </>
  );
}
