"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui-kit";
import { cn } from "@/lib/utils";
import { useInterviewerId } from "@/components/session";
import { interviewerActions, useDb } from "@/lib/mock/store";

const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
const slots = ["09:00", "10:00", "11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00"];

export default function AvailabilityPage() {
  const db = useDb();
  const me = useInterviewerId();
  const saved = db.interviewers.find((x) => x.id === me)?.availability ?? [];
  const [on, setOn] = useState<Set<string>>(new Set(saved));
  useEffect(() => setOn(new Set(saved)), [me, saved.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = [...on].sort().join() !== [...saved].sort().join();
  const toggle = (k: string) => {
    const n = new Set(on);
    n.has(k) ? n.delete(k) : n.add(k);
    setOn(n);
  };

  return (
    <>
      <PageHeader
        title="My availability"
        description={on.size ? `${on.size} weekly one-hour slots (IST). HR can only book you inside these slots.` : "No slots published: HR can book you at any time Mon–Fri 09:00–18:00 IST. Publish slots to limit when you can be booked."}
        actions={
          <>
            <Button variant="outline" disabled={!dirty} onClick={() => setOn(new Set(saved))}>
              Discard
            </Button>
            <Button variant="outline" disabled={!on.size} onClick={() => setOn(new Set())}>
              Clear
            </Button>
            <Button
              disabled={!dirty}
              onClick={async () => {
                const r = await interviewerActions.setAvailability(me, [...on].sort());
                if (r.ok) toast.success(on.size ? "Availability saved" : "Availability cleared: HR can book any working hour (Mon–Fri 09:00–18:00 IST)");
                else toast.error(r.error);
              }}
            >
              Save
            </Button>
          </>
        }
      />
      <div className="overflow-x-auto rounded-xl border bg-card p-4 shadow-card">
        <div className="grid min-w-[520px] grid-cols-[64px_repeat(5,1fr)] gap-2">
          <div />
          {days.map((d) => (
            <p key={d} className="text-center text-xs font-semibold text-muted-foreground">
              {d}
            </p>
          ))}
          {slots.map((s) => (
            <div key={s} className="contents">
              <p className="self-center font-mono text-xs text-muted-foreground">{s}</p>
              {days.map((d) => {
                const k = `${d}-${s}`;
                return (
                  <button
                    key={k}
                    onClick={() => toggle(k)}
                    aria-pressed={on.has(k)}
                    className={cn(
                      "h-11 rounded-lg border text-xs font-medium transition",
                      on.has(k)
                        ? "border-primary bg-ai text-primary-foreground shadow-glow"
                        : "hover:border-primary/40 hover:bg-accent"
                    )}
                  >
                    {on.has(k) ? "Available" : ""}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
