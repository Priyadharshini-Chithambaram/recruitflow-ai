"use client";

import { use, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Mail, Phone, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, Initials, Panel, StatusBadge } from "@/components/ui-kit";
import { api, errorMessage } from "@/lib/api-client";
import { interviewerActions } from "@/lib/mock/store";
import type { Interviewer } from "@/lib/mock/types";
import { SCHEDULING_TZ_LABEL } from "@/lib/scheduling";

type Detail = {
  interviewer: Interviewer;
  invites: { id: string; sentAt: string; expiresAt: string; state: string; delivery: string; deliveryError: string | null }[];
  interviews: { id: string; round: string; kind: string; when: string; duration: number; status: string; feedback: string; provider: string; candidateId: string; candidateName: string; jobTitle: string }[];
};

export default function InterviewerDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [data, setData] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    api<Detail>(`/api/interviewers/${id}`)
      .then((d) => (setData(d), setError(null)))
      .catch((e) => setError(errorMessage(e)));
  }, [id]);
  useEffect(load, [load]);

  if (error) return <EmptyState text={error} action={<Button asChild variant="outline"><Link href="/hr/interviewers">All interviewers</Link></Button>} />;
  if (!data)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading…
      </p>
    );
  const p = data.interviewer;
  const status = p.accountStatus ?? "Pending activation";

  const act = async (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, ok: string) => {
    setBusy(true);
    const r = await fn();
    setBusy(false);
    if (!r.ok) return toast.error(r.error);
    toast.success(ok);
    load();
  };

  return (
    <>
      <Link href="/hr/interviewers" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Interviewers
      </Link>
      <div className="mb-6 flex flex-col gap-4 rounded-xl border bg-card p-5 shadow-card sm:flex-row sm:items-center">
        <Initials name={p.name} className="size-12 text-sm" />
        <div className="flex-1">
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold tracking-tight">
            {p.name} <StatusBadge value={status} />
          </h1>
          <p className="text-sm text-muted-foreground">
            {p.title} · {p.department} · {p.experienceYears} yrs
          </p>
          <p className="mt-1 flex flex-wrap gap-x-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <Mail className="size-3" /> {p.email}
            </span>
            {p.phone && (
              <span className="flex items-center gap-1">
                <Phone className="size-3" /> {p.phone}
              </span>
            )}
            {p.activatedAt && <span>Activated {p.activatedAt}</span>}
            {p.lastLoginAt && <span>Last sign-in {p.lastLoginAt}</span>}
          </p>
        </div>
        <div className="flex gap-2">
          {status === "Pending activation" ? (
            <Button variant="outline" disabled={busy} onClick={() => act(() => interviewerActions.resendInvite(p.id), `A new activation link was sent to ${p.email}`)}>
              <Send className="size-4" /> Resend invite
            </Button>
          ) : (
            <Button variant="outline" disabled={busy} onClick={() => act(() => interviewerActions.update(p.id, { active: status !== "Active" }), status === "Active" ? "Account deactivated" : "Account reactivated")}>
              {status === "Active" ? "Deactivate" : "Reactivate"}
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <Panel title={`Interviews (${data.interviews.length})`}>
          {data.interviews.length === 0 ? (
            <p className="text-sm text-muted-foreground">No interviews yet.</p>
          ) : (
            <ul className="divide-y text-sm">
              {data.interviews.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center gap-2 py-2.5">
                  <div className="min-w-0 flex-1">
                    <Link href={`/hr/interviews/${i.id}`} className="font-medium hover:underline">
                      {i.candidateName}
                    </Link>
                    <p className="text-xs text-muted-foreground">
                      {i.round} · {i.jobTitle} · {i.when} {SCHEDULING_TZ_LABEL} · {i.duration}m · {i.provider}
                    </p>
                  </div>
                  <StatusBadge value={i.status} />
                  {i.status !== "Cancelled" && <StatusBadge value={i.feedback} />}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <div className="space-y-6">
          <Panel title="Profile">
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap gap-1">
                {p.skills.map((s) => (
                  <span key={s} className="rounded bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-foreground">
                    {s}
                  </span>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">Domains: {p.domains.join(", ") || "—"}</p>
              <p className="text-xs text-muted-foreground">Up to {p.maxPerWeek} interviews a week</p>
              <p className="text-xs text-muted-foreground">Availability: {p.availability.length ? p.availability.join(", ") : `any working hour (Mon–Fri 09:00–18:00 ${SCHEDULING_TZ_LABEL})`}</p>
              {p.bio && <p className="text-xs italic text-muted-foreground">{p.bio}</p>}
            </div>
          </Panel>
          <Panel title="Activation links">
            {data.invites.length === 0 ? (
              <p className="text-sm text-muted-foreground">None.</p>
            ) : (
              <ul className="space-y-2 text-xs">
                {data.invites.map((t) => (
                  <li key={t.id} className="rounded-lg border p-2.5">
                    <p className="flex items-center justify-between">
                      <span>Sent {t.sentAt}</span>
                      <StatusBadge value={t.state} />
                    </p>
                    <p className="text-muted-foreground">
                      Expires {t.expiresAt} · email {t.delivery.toLowerCase()}
                      {t.deliveryError && `: ${t.deliveryError}`}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
