"use client";

import Link from "next/link";
import { useState, type DragEvent } from "react";
import { toast } from "sonner";
import { FilterSelect, Initials, MatchScore, PageHeader } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MIN_REASON, manualMoveError } from "@/lib/validation/candidate";
import { applicationActions, sel, useDb } from "@/lib/mock/store";
import { allStages } from "@/lib/mock/logic";
import type { Stage } from "@/lib/mock/types";
import { cn } from "@/lib/utils";

export default function PipelinePage() {
  const db = useDb();
  const [job, setJob] = useState("all");
  const [over, setOver] = useState<Stage | null>(null);
  const [pending, setPending] = useState<{ id: string; stage: Stage } | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const apps = db.applications.filter((a) => job === "all" || a.jobId === job);

  const drop = (e: DragEvent, stage: Stage) => {
    const id = e.dataTransfer.getData("text/plain");
    setOver(null);
    const a = apps.find((x) => x.id === id);
    if (!a || a.stage === stage) return;
    const err = manualMoveError(a.stage, stage, "placeholder reason");
    if (err) return toast.error(err);
    setReason("");
    setPending({ id, stage });
  };
  const pa = pending ? db.applications.find((a) => a.id === pending.id) : undefined;

  return (
    <>
      <PageHeader
        title="Recruitment pipeline"
        description="Each card is an application. Dragging is a manual move that needs a reason and is recorded in the history. Offer and Hired are reached only through the decision and offer flows."
        actions={<FilterSelect value={job} onChange={setJob} options={[{ value: "all", label: "All jobs" }, ...db.jobs.map((j) => ({ value: j.id, label: j.title }))]} className="w-52" />}
      />
      <div className="-mx-4 flex gap-4 overflow-x-auto px-4 pb-4 md:-mx-0 md:px-0">
        {allStages.map((s) => {
          const cs = apps.filter((a) => a.stage === s).sort((a, b) => b.match - a.match);
          return (
            <div
              key={s}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(s);
              }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => drop(e, s)}
              className={cn("flex w-64 shrink-0 flex-col rounded-xl border bg-muted/40 p-2 transition-colors", over === s && "border-primary bg-accent", s === "Rejected" && "bg-destructive/5")}
            >
              <div className="flex items-center justify-between px-2 py-2">
                <p className="text-sm font-semibold">{s}</p>
                <span className="rounded-full bg-card px-2 py-0.5 font-mono text-xs text-muted-foreground">{cs.length}</span>
              </div>
              <div className="min-h-24 space-y-2">
                {cs.map((a) => {
                  const c = sel.candidate(db, a.candidateId);
                  if (!c) return null;
                  return (
                    <div key={a.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", a.id)} className="cursor-grab rounded-lg border bg-card p-3 shadow-card transition hover:border-primary/30 active:cursor-grabbing">
                      <div className="flex items-center gap-2.5">
                        <Initials name={c.name} className="size-7 text-[10px]" />
                        <div className="min-w-0">
                          <Link href={`/hr/candidates/${c.id}?app=${a.id}`} className="block truncate text-sm font-medium hover:text-primary">
                            {c.name}
                          </Link>
                          <p className="truncate text-xs text-muted-foreground">{sel.jobTitle(db, a.jobId)}</p>
                        </div>
                      </div>
                      <div className="mt-3 flex items-center justify-between">
                        {a.screening ? <MatchScore value={a.match} /> : <span className="text-[11px] text-muted-foreground">Not screened</span>}
                        <span className={cn("text-[11px]", a.status === "On Hold" ? "text-warning-foreground" : "text-muted-foreground")}>{a.status}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      <Dialog open={!!pending} onOpenChange={(o) => !o && setPending(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{`Move ${pa ? sel.candidateName(db, pa.candidateId) : ""} to ${pending?.stage}?`}</DialogTitle>
            <DialogDescription>This manual move bypasses the automated workflow gates. The reason is recorded in the application history and audit log.</DialogDescription>
          </DialogHeader>
          <Textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (required)" aria-label="Reason for stage change" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)}>
              Cancel
            </Button>
            <Button
              disabled={reason.trim().length < MIN_REASON || busy}
              onClick={async () => {
                if (!pending || !pa) return;
                setBusy(true);
                const r = await applicationActions.moveStage(pending.id, pending.stage, reason.trim());
                setBusy(false);
                if (!r.ok) return toast.error(r.error);
                toast.success(`${sel.candidateName(db, pa.candidateId)} moved to ${pending.stage}`);
                setPending(null);
              }}
            >
              Move
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
