"use client";

import { useState } from "react";
import Link from "next/link";
import { addDays, format, parseISO, startOfWeek } from "date-fns";
import { Building2, ChevronLeft, ChevronRight, Link2, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusBadge } from "@/components/ui-kit";
import { CancelInterviewDialog, LinkSourceBadge, RescheduleDialog } from "@/components/schedule-dialog";
import { sel, useDb } from "@/lib/mock/store";
import { DEMO_TODAY } from "@/lib/mock/logic";
import type { Interview } from "@/lib/mock/types";
import { cn } from "@/lib/utils";

const hours = [9, 10, 11, 12, 13, 14, 15, 16, 17];
const endTime = (i: Interview) => {
  const m = Number(i.time.slice(0, 2)) * 60 + Number(i.time.slice(3, 5)) + i.duration;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** Week calendar shared by HR (all interviews, can reschedule/cancel) and interviewers (own interviews, read-only). */
export function InterviewCalendar({ interviewerId, canManage, detailHref, showCancelled: initialCancelled = false }: { interviewerId?: string; canManage?: boolean; detailHref?: (i: Interview) => string; showCancelled?: boolean }) {
  const db = useDb();
  const [anchor, setAnchor] = useState(parseISO(DEMO_TODAY));
  const [open, setOpen] = useState<Interview | null>(null);
  const [resched, setResched] = useState<Interview | null>(null);
  const [cancel, setCancel] = useState<Interview | null>(null);
  const [showCancelled, setShowCancelled] = useState(initialCancelled);
  const list = db.interviews.filter((i) => (!interviewerId || i.interviewerId === interviewerId) && (showCancelled || i.status !== "Cancelled"));
  const start = startOfWeek(anchor, { weekStartsOn: 1 });
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
  const key = (x: Date) => format(x, "yyyy-MM-dd");
  const weekCount = list.filter((i) => i.date >= key(days[0] ?? start) && i.date <= key(days[6] ?? start)).length;
  const tone = (i: Interview) => (i.status === "Cancelled" ? "border-muted-foreground/40 bg-muted line-through opacity-70" : i.status === "Completed" ? "border-success bg-success/10" : i.kind === "HR" ? "border-info bg-info/10" : "border-primary bg-accent");
  const live = open ? db.interviews.find((i) => i.id === open.id) ?? null : null;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Week of <b className="text-foreground">{format(start, "MMM d, yyyy")}</b> · {weekCount} interview(s)
        </p>
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <input type="checkbox" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Show cancelled
          </label>
          <div className="flex rounded-lg border bg-card">
            <Button variant="ghost" size="icon" onClick={() => setAnchor(addDays(anchor, -7))} aria-label="Previous week">
              <ChevronLeft className="size-4" />
            </Button>
            <Button variant="ghost" onClick={() => setAnchor(parseISO(DEMO_TODAY))}>
              Today
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setAnchor(addDays(anchor, 7))} aria-label="Next week">
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-3 text-[11px] text-muted-foreground">
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-sm border-l-2 border-primary bg-accent" /> Technical
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-sm border-l-2 border-info bg-info/10" /> HR
        </span>
        <span className="flex items-center gap-1">
          <span className="size-2.5 rounded-sm border-l-2 border-success bg-success/10" /> Completed
        </span>
      </div>

      <div className="hidden overflow-hidden rounded-xl border bg-card shadow-card md:block">
        <div className="grid grid-cols-[60px_repeat(7,1fr)] border-b">
          <div />
          {days.map((x) => (
            <div key={key(x)} className={cn("border-l px-2 py-3 text-center", key(x) === DEMO_TODAY && "bg-accent")}>
              <p className="text-xs text-muted-foreground">{format(x, "EEE")}</p>
              <p className="font-mono text-lg font-semibold">{format(x, "d")}</p>
            </div>
          ))}
        </div>
        {hours.map((h) => (
          <div key={h} className="grid min-h-16 grid-cols-[60px_repeat(7,1fr)] border-b last:border-b-0">
            <div className="px-2 py-1 text-right font-mono text-[11px] text-muted-foreground">{h}:00</div>
            {days.map((x) => (
              <div key={key(x)} className="space-y-1 border-l p-1">
                {list
                  .filter((i) => i.date === key(x) && Number(i.time.slice(0, 2)) === h)
                  .map((i) => (
                    <button key={i.id} onClick={() => setOpen(i)} className={cn("block w-full rounded-md border-l-2 px-2 py-1 text-left text-[11px] hover:ring-1 hover:ring-primary/40", tone(i))}>
                      <p className="truncate font-semibold">{sel.candidateName(db, i.candidateId)}</p>
                      <p className="truncate text-muted-foreground">
                        {i.time} · {interviewerId ? i.round : i.interviewer}
                      </p>
                    </button>
                  ))}
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className="space-y-4 md:hidden">
        {days.map((x) => {
          const evs = list.filter((i) => i.date === key(x)).sort((a, b) => a.time.localeCompare(b.time));
          return (
            <div key={key(x)}>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{format(x, "EEEE, MMM d")}</p>
              {evs.length ? (
                evs.map((i) => (
                  <button key={i.id} onClick={() => setOpen(i)} className="mb-2 flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left shadow-card">
                    <span className="font-mono text-sm font-semibold">{i.time}</span>
                    <div className="flex-1">
                      <p className="font-medium">{sel.candidateName(db, i.candidateId)}</p>
                      <p className="text-xs text-muted-foreground">
                        {i.round} · with {i.interviewer}
                      </p>
                    </div>
                    {i.mode === "Video" ? <Video className="size-4 text-muted-foreground" /> : <Building2 className="size-4 text-muted-foreground" />}
                  </button>
                ))
              ) : (
                <p className="text-xs text-muted-foreground">No interviews</p>
              )}
            </div>
          );
        })}
      </div>

      <Dialog open={!!live} onOpenChange={(o) => !o && setOpen(null)}>
        {live && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{live.round}</DialogTitle>
              <DialogDescription>
                {sel.candidateName(db, live.candidateId)} · {sel.jobTitle(db, db.applications.find((a) => a.id === live.applicationId)?.jobId ?? "")}
              </DialogDescription>
            </DialogHeader>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">When</dt>
                <dd>
                  {live.date} · {live.time}–{endTime(live)} ({live.duration}m)
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Interviewer</dt>
                <dd>{live.interviewer}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Meeting provider</dt>
                <dd>{live.provider}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Status</dt>
                <dd>
                  <StatusBadge value={live.status} />
                </dd>
              </div>
              {live.meetingLink && live.provider !== "Onsite" && (
                <div className="col-span-2">
                  <dt className="flex items-center gap-2 text-xs text-muted-foreground">
                    Meeting link <LinkSourceBadge source={live.linkSource} />
                  </dt>
                  <dd className="flex items-center gap-1 break-all font-mono text-xs">
                    <Link2 className="size-3 shrink-0" />
                    <a href={live.meetingLink} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                      {live.meetingLink}
                    </a>
                  </dd>
                </div>
              )}
              {live.rescheduledFrom && <p className="col-span-2 text-xs text-muted-foreground">Rescheduled from {live.rescheduledFrom}</p>}
              {live.cancelReason && <p className="col-span-2 text-xs text-muted-foreground">Cancelled: {live.cancelReason}</p>}
              {live.meetingStatus === "cancel_failed" && <p className="col-span-2 text-xs text-warning-foreground">The {live.provider} meeting could not be removed automatically; delete it in {live.provider}.</p>}
            </dl>
            <DialogFooter className="gap-2">
              {detailHref && (
                <Button variant="outline" asChild>
                  <Link href={detailHref(live)}>Open</Link>
                </Button>
              )}
              {live.meetingLink && live.status === "Scheduled" && live.provider !== "Onsite" && (
                <Button variant="outline" asChild>
                  <a href={live.meetingLink} target="_blank" rel="noopener noreferrer">
                    View Meeting
                  </a>
                </Button>
              )}
              {canManage && live.status === "Scheduled" && (
                <>
                  <Button variant="outline" onClick={() => (setResched(live), setOpen(null))}>
                    Reschedule
                  </Button>
                  <Button variant="destructive" onClick={() => (setCancel(live), setOpen(null))}>
                    Cancel interview
                  </Button>
                </>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
      {canManage && (
        <>
          <RescheduleDialog interview={resched} onOpenChange={(o) => !o && setResched(null)} />
          <CancelInterviewDialog interview={cancel} onOpenChange={(o) => !o && setCancel(null)} />
        </>
      )}
    </>
  );
}
