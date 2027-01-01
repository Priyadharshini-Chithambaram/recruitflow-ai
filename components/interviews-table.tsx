"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Check, ChevronsUpDown, MoreHorizontal, Search, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EmptyState, FilterSelect, StatusBadge } from "@/components/ui-kit";
import { CancelInterviewDialog, RescheduleDialog } from "@/components/schedule-dialog";
import { useViewer } from "@/components/session";
import { listStatusOf, type ListStatus } from "@/lib/hr-round";
import { sel, useDb } from "@/lib/mock/store";
import type { Interview } from "@/lib/mock/types";
import { cn } from "@/lib/utils";

export type InterviewListFilters = { type: "all" | "Technical" | "HR"; assigned: "all" | "me"; status: "all" | ListStatus; interviewer: string; from: string; to: string; q: string };
export const defaultListFilters: InterviewListFilters = { type: "all", assigned: "all", status: "all", interviewer: "", from: "", to: "", q: "" };
const STATUSES: ListStatus[] = ["Scheduled", "Feedback Pending", "Completed", "Cancelled"];
const PAGE = 10;

/** Read list filters from the URL (dashboard shortcuts link here with filters applied). */
export function filtersFromSearch(sp: URLSearchParams): InterviewListFilters {
  const pick = <T extends string>(v: string | null, allowed: readonly T[], d: T): T => (v && (allowed as readonly string[]).includes(v) ? (v as T) : d);
  return {
    type: pick(sp.get("type"), ["all", "Technical", "HR"] as const, "all"),
    assigned: pick(sp.get("assigned"), ["all", "me"] as const, "all"),
    status: pick(sp.get("status"), ["all", ...STATUSES] as const, "all"),
    interviewer: sp.get("interviewer") ?? "",
    from: sp.get("from") ?? "",
    to: sp.get("to") ?? "",
    q: sp.get("q") ?? "",
  };
}

/** Searchable interviewer filter (interviewers and HR hosts that appear in the list). */
function InterviewerFilter({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.id === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between font-normal sm:w-48">
          <span className="truncate">{current?.name ?? "All interviewers"}</span>
          <ChevronsUpDown className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-0" align="start">
        <Command>
          <CommandInput placeholder="Search interviewer…" />
          <CommandList>
            <CommandEmpty>No interviewer found.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="__all" onSelect={() => (onChange(""), setOpen(false))}>
                All interviewers {!value && <Check className="ml-auto size-4" />}
              </CommandItem>
              {options.map((o) => (
                <CommandItem key={o.id} value={`${o.name} ${o.id}`} onSelect={() => (onChange(o.id), setOpen(false))}>
                  <span className="truncate">{o.name}</span>
                  {o.id === value && <Check className="ml-auto size-4" />}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Technical and HR interviews in one table: filters (type, assignment, status, interviewer, dates),
 * search, sorting and pagination; contextual actions per row, secondary ones in the ⋯ menu.
 */
export function InterviewList({ initial }: { initial: InterviewListFilters }) {
  const db = useDb();
  const viewer = useViewer();
  const [f, setF] = useState(initial);
  const [desc, setDesc] = useState(false);
  const [page, setPage] = useState(0);
  const [resched, setResched] = useState<Interview | null>(null);
  const [cancel, setCancel] = useState<Interview | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => setF(initial), [initial]);
  useEffect(() => setPage(0), [f, desc]);

  const set = <K extends keyof InterviewListFilters>(k: K, v: InterviewListFilters[K]) => setF((x) => ({ ...x, [k]: v }));
  const interviewerOptions = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of db.interviews) m.set(i.interviewerId, i.hostUserId === viewer.id ? `${i.interviewer} (You)` : i.interviewer);
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [db.interviews, viewer.id]);

  const rows = useMemo(() => {
    const q = f.q.trim().toLowerCase();
    return db.interviews
      .filter((i) => f.type === "all" || i.kind === f.type)
      .filter((i) => f.assigned === "all" || i.hostUserId === viewer.id)
      .filter((i) => f.status === "all" || listStatusOf(i, now) === f.status)
      .filter((i) => !f.interviewer || i.interviewerId === f.interviewer)
      .filter((i) => (!f.from || i.date >= f.from) && (!f.to || i.date <= f.to))
      .filter((i) => !q || sel.candidateName(db, i.candidateId).toLowerCase().includes(q) || i.interviewer.toLowerCase().includes(q) || i.round.toLowerCase().includes(q))
      .sort((a, b) => (desc ? -1 : 1) * ((a.startsAt ?? `${a.date}T${a.time}`).localeCompare(b.startsAt ?? `${b.date}T${b.time}`)));
  }, [db, f, desc, viewer.id, now]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const shown = rows.slice(page * PAGE, page * PAGE + PAGE);
  const active = Object.entries(f).filter(([k, v]) => v && v !== "all" && k !== "q").length;

  const perms = (i: Interview) => {
    const hr = i.kind === "HR";
    const responsible = hr && (viewer.role === "admin" || i.responsibleUserId === viewer.id);
    const mine = hr && i.hostUserId === viewer.id;
    return { mine, canManage: i.status === "Scheduled" && (!hr || responsible || mine) };
  };
  const primary = (i: Interview) => {
    const s = listStatusOf(i, now);
    const { mine } = perms(i);
    if (s === "Scheduled" && i.meetingLink && (mine || i.kind === "Technical"))
      return mine ? (
        <Button size="sm" asChild>
          <a href={i.meetingLink} target="_blank" rel="noopener noreferrer">
            <Video className="size-4" /> Join meeting
          </a>
        </Button>
      ) : null;
    if (s === "Feedback Pending" && mine)
      return (
        <Button size="sm" asChild>
          <Link href={`/hr/interviews/${i.id}`}>Submit feedback</Link>
        </Button>
      );
    if (s === "Feedback Pending") return <StatusBadge value="Awaiting Feedback" />;
    if (s === "Completed")
      return (
        <Button size="sm" variant="outline" asChild>
          <Link href={`/hr/interviews/${i.id}`}>View feedback</Link>
        </Button>
      );
    return null;
  };
  const viewBtn = (i: Interview) => (
    <Button size="sm" variant="outline" asChild>
      <Link href={`/hr/interviews/${i.id}`}>View details</Link>
    </Button>
  );
  const menu = (i: Interview) => {
    const { canManage } = perms(i);
    const started = !!i.startsAt && Date.parse(i.startsAt) <= now;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="More actions">
            <MoreHorizontal className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem asChild>
            <Link href={`/hr/interviews/${i.id}`}>View details</Link>
          </DropdownMenuItem>
          <DropdownMenuItem asChild>
            <Link href={`/hr/candidates/${i.candidateId}?app=${i.applicationId}`}>Open candidate</Link>
          </DropdownMenuItem>
          {canManage && (
            <>
              <DropdownMenuSeparator />
              {!(i.kind === "HR" && started) && <DropdownMenuItem onSelect={() => setResched(i)}>{i.kind === "HR" ? "Reschedule / reassign" : "Reschedule"}</DropdownMenuItem>}
              <DropdownMenuItem className="text-destructive" onSelect={() => setCancel(i)}>
                Cancel interview
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };
  const who = (i: Interview) => (
    <span className="flex items-center gap-1.5">
      {i.interviewer}
      {i.hostUserId === viewer.id && <span className="rounded bg-primary/10 px-1.5 text-[10px] font-semibold text-primary">You</span>}
    </span>
  );
  const typeBadge = (i: Interview) => <span className={cn("rounded-full border px-2 py-0.5 text-[11px] font-medium", i.kind === "HR" ? "border-info/30 bg-info/10 text-info" : "border-primary/20 bg-accent text-accent-foreground")}>{i.kind === "HR" ? "HR" : "Technical"}</span>;

  return (
    <>
      <div className="mb-4 flex flex-col gap-2 lg:flex-row lg:flex-wrap lg:items-center">
        <div className="relative lg:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={f.q} onChange={(e) => set("q", e.target.value)} placeholder="Search candidate, interviewer, round…" className="pl-8" aria-label="Search interviews" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <FilterSelect value={f.type} onChange={(v) => set("type", v as InterviewListFilters["type"])} options={[{ value: "all", label: "All types" }, { value: "Technical", label: "Technical" }, { value: "HR", label: "HR" }]} className="sm:w-36" />
          <FilterSelect value={f.assigned} onChange={(v) => set("assigned", v as InterviewListFilters["assigned"])} options={[{ value: "all", label: "All interviews" }, { value: "me", label: "Assigned to me" }]} className="sm:w-40" />
          <FilterSelect value={f.status} onChange={(v) => set("status", v as InterviewListFilters["status"])} options={[{ value: "all", label: "All statuses" }, ...STATUSES.map((s) => ({ value: s, label: s }))]} className="sm:w-44" />
          <InterviewerFilter value={f.interviewer} onChange={(v) => set("interviewer", v)} options={interviewerOptions} />
        </div>
        <div className="flex items-center gap-2">
          <Input type="date" value={f.from} onChange={(e) => set("from", e.target.value)} aria-label="From date" className="w-40" />
          <span className="text-xs text-muted-foreground">to</span>
          <Input type="date" value={f.to} min={f.from || undefined} onChange={(e) => set("to", e.target.value)} aria-label="To date" className="w-40" />
        </div>
        {(active > 0 || f.q) && (
          <Button variant="ghost" size="sm" onClick={() => setF(defaultListFilters)}>
            Clear filters
          </Button>
        )}
      </div>

      {rows.length === 0 ? (
        <EmptyState text={db.interviews.length ? "No interviews match these filters." : "No interviews scheduled yet."} />
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-xl border bg-card shadow-card md:block">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Candidate</th>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 font-medium">Interviewer</th>
                  <th className="px-4 py-2.5 font-medium">
                    <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setDesc((d) => !d)} aria-label="Sort by date">
                      Date {desc ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />}
                    </button>
                  </th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {shown.map((i) => (
                  <tr key={i.id} className="hover:bg-muted/30">
                    <td className="px-4 py-3">
                      <Link href={`/hr/candidates/${i.candidateId}?app=${i.applicationId}`} className="font-medium hover:text-primary">
                        {sel.candidateName(db, i.candidateId)}
                      </Link>
                      <p className="text-xs text-muted-foreground">{i.round}</p>
                    </td>
                    <td className="px-4 py-3">{typeBadge(i)}</td>
                    <td className="px-4 py-3">{who(i)}</td>
                    <td className="px-4 py-3 font-mono text-xs">
                      {i.date} {i.time}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge value={listStatusOf(i, now)} />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        {primary(i) ?? viewBtn(i)}
                        {menu(i)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-2 md:hidden">
            {shown.map((i) => (
              <li key={i.id} className="rounded-xl border bg-card p-3 shadow-card">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-medium">{sel.candidateName(db, i.candidateId)}</p>
                    <p className="text-xs text-muted-foreground">
                      {i.date} {i.time} · {i.round}
                    </p>
                  </div>
                  {menu(i)}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                  {typeBadge(i)}
                  <StatusBadge value={listStatusOf(i, now)} />
                  {who(i)}
                </div>
                <div className="mt-2">{primary(i) ?? viewBtn(i)}</div>
              </li>
            ))}
          </ul>

          <div className="mt-3 flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {page * PAGE + 1}–{Math.min(rows.length, page * PAGE + PAGE)} of {rows.length}
            </span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button variant="outline" size="sm" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        </>
      )}
      <RescheduleDialog interview={resched} onOpenChange={(o) => !o && setResched(null)} />
      <CancelInterviewDialog interview={cancel} onOpenChange={(o) => !o && setCancel(null)} />
    </>
  );
}
