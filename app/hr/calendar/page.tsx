"use client";

import { useEffect, useState } from "react";
import { CalendarDays, CalendarPlus, List } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui-kit";
import { InterviewCalendar } from "@/components/interview-calendar";
import { InterviewList, defaultListFilters, filtersFromSearch, type InterviewListFilters } from "@/components/interviews-table";
import { ScheduleInterviewDialog } from "@/components/schedule-dialog";

/** Interviews: technical and HR, as a week calendar or a filterable list (`?view=list&type=HR&assigned=me&status=…`). */
export default function CalendarPage() {
  const [kind, setKind] = useState<"Technical" | "HR" | null>(null);
  const [view, setView] = useState<"calendar" | "list">("calendar");
  const [filters, setFilters] = useState<InterviewListFilters>(defaultListFilters);
  // AppShell renders pages only on the client, after the session check, so the URL is available here.
  useEffect(() => {
    const apply = () => {
      const sp = new URLSearchParams(window.location.search);
      setView(sp.get("view") === "list" ? "list" : "calendar");
      setFilters(filtersFromSearch(sp));
    };
    apply();
    window.addEventListener("popstate", apply);
    return () => window.removeEventListener("popstate", apply);
  }, []);
  const switchView = (v: "calendar" | "list") => {
    setView(v);
    const url = new URL(window.location.href);
    if (v === "list") url.searchParams.set("view", "list");
    else url.searchParams.delete("view");
    window.history.replaceState(null, "", url);
  };

  return (
    <>
      <PageHeader
        title="Interviews"
        description="Technical and HR interviews. Open one to join, reschedule, reassign, cancel or submit feedback."
        actions={
          <>
            <div className="flex rounded-lg border border-border bg-card p-0.5" role="group" aria-label="View">
              {(
                [
                  ["calendar", "Calendar", CalendarDays],
                  ["list", "List", List],
                ] as const
              ).map(([v, label, Icon]) => (
                <button
                  key={v}
                  onClick={() => switchView(v)}
                  aria-pressed={view === v}
                  className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                >
                  <Icon className="size-3.5" /> {label}
                </button>
              ))}
            </div>
            <Button variant="outline" onClick={() => setKind("HR")}>
              <CalendarPlus className="size-4" /> HR interview
            </Button>
            <Button onClick={() => setKind("Technical")}>
              <CalendarPlus className="size-4" /> Technical interview
            </Button>
          </>
        }
      />
      {view === "list" ? <InterviewList initial={filters} /> : <InterviewCalendar canManage detailHref={(i) => `/hr/interviews/${i.id}`} />}
      {kind && <ScheduleInterviewDialog open={!!kind} onOpenChange={(o) => !o && setKind(null)} kind={kind} />}
    </>
  );
}
