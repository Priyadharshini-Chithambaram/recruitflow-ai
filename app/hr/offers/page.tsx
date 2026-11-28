"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Handshake, Plus, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyState, Field, FilterSelect, Initials, PageHeader, StatCard, StatusBadge } from "@/components/ui-kit";
import { offerActions, sel, useDb } from "@/lib/mock/store";
import { DEMO_TODAY } from "@/lib/mock/logic";
import type { Offer } from "@/lib/mock/types";

export default function OffersPage() {
  const db = useDb();
  const list = db.offers;
  const [open, setOpen] = useState(false);
  const eligible = db.applications.filter((a) => a.stage === "Offer" && !db.offers.some((o) => o.applicationId === a.id && o.status !== "Declined"));
  const [d, setD] = useState({ applicationId: "", ctc: "", joining: "2026-12-01" });
  useEffect(() => {
    if (open) setD({ applicationId: eligible[0]?.id ?? "", ctc: eligible[0]?.hrEvaluation?.expectedCtc ?? "", joining: "2026-12-01" });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const create = () => {
    const app = db.applications.find((a) => a.id === d.applicationId);
    if (!app) return toast.error("Select a selected candidate");
    if (!d.ctc.trim()) return toast.error("Enter the offered CTC");
    if (d.joining < DEMO_TODAY) return toast.error("Joining date can't be in the past");
    offerActions.create({ candidateId: app.candidateId, applicationId: app.id, jobId: app.jobId, ctc: d.ctc.trim(), joining: d.joining, status: "Draft" });
    setOpen(false);
    toast.success("Offer drafted");
  };
  const set = (o: Offer, s: Offer["status"]) => {
    offerActions.setStatus(o.id, s);
    toast.success(s === "Sent" ? "Offer marked as sent (simulated — no email delivered)" : `Offer ${s.toLowerCase()}`);
  };
  const count = (s: string) => list.filter((o) => o.status === s).length;

  return (
    <>
      <PageHeader
        title="Offers"
        description="Candidates marked Selected in the final decision appear here. Accepting an offer marks the candidate Hired; declining marks them Rejected."
        actions={
          <Button onClick={() => setOpen(true)} disabled={!eligible.length} title={!eligible.length ? "No selected candidates without an offer" : undefined}>
            <Plus className="size-4" /> New offer
          </Button>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Total offers" value={list.length} icon={Handshake} />
        <StatCard label="Awaiting response" value={count("Sent") + count("Negotiating")} />
        <StatCard label="Accepted" value={count("Accepted")} />
        <StatCard label="Acceptance rate" value={`${Math.round((count("Accepted") / Math.max(1, count("Accepted") + count("Declined"))) * 100)}%`} />
      </div>
      {list.length === 0 ? (
        <EmptyState text="No offers yet." />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card shadow-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  {["Candidate", "Role", "CTC", "Joining", "Sent", "Status", ""].map((h) => (
                    <th key={h} className="px-4 py-3 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {list.map((o) => (
                  <tr key={o.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <Initials name={sel.candidateName(db, o.candidateId)} className="size-7 text-[10px]" />
                        <Link href={`/hr/candidates/${o.candidateId}?app=${o.applicationId}`} className="font-medium hover:text-primary">
                          {sel.candidateName(db, o.candidateId)}
                        </Link>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{sel.jobTitle(db, o.jobId)}</td>
                    <td className="px-4 py-3 font-mono">{o.ctc}</td>
                    <td className="px-4 py-3 text-muted-foreground">{o.joining}</td>
                    <td className="px-4 py-3 text-muted-foreground">{o.sentAt ?? "—"}</td>
                    <td className="px-4 py-3">
                      <StatusBadge value={o.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {o.status === "Draft" && (
                        <Button size="sm" onClick={() => set(o, "Sent")}>
                          <Send className="size-4" /> Send
                        </Button>
                      )}
                      {(o.status === "Sent" || o.status === "Negotiating") && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button size="sm" variant="outline">
                              Record response
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => set(o, "Accepted")}>Accepted → Hired</DropdownMenuItem>
                            {o.status !== "Negotiating" && <DropdownMenuItem onClick={() => set(o, "Negotiating")}>Negotiating</DropdownMenuItem>}
                            <DropdownMenuItem className="text-destructive" onClick={() => set(o, "Declined")}>
                              Declined
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New offer</DialogTitle>
            <DialogDescription>Only candidates with a Selected final decision can receive an offer.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <Field label="Candidate">
              <FilterSelect value={d.applicationId} onChange={(v) => setD({ ...d, applicationId: v, ctc: db.applications.find((a) => a.id === v)?.hrEvaluation?.expectedCtc ?? d.ctc })} options={eligible.map((a) => ({ value: a.id, label: `${sel.candidateName(db, a.candidateId)} · ${sel.jobTitle(db, a.jobId)}` }))} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="CTC">
                <Input value={d.ctc} onChange={(e) => setD({ ...d, ctc: e.target.value })} placeholder="₹18 LPA" />
              </Field>
              <Field label="Joining date">
                <Input type="date" min={DEMO_TODAY} value={d.joining} onChange={(e) => setD({ ...d, joining: e.target.value })} />
              </Field>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={create}>Create draft</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
