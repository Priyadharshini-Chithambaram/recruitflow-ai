"use client";

import Link from "next/link";
import { useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { EmptyState, FilterSelect, Initials, opts, PageHeader, Pager, usePaged } from "@/components/ui-kit";
import { useActivity } from "@/lib/use-activity";

export default function AuditPage() {
  const [everything, setEverything] = useState(false);
  const { items: all, loading } = useActivity(500, everything);
  const [q, setQ] = useState("");
  const [actor, setActor] = useState("all");
  const rows = all.filter((l) => (actor === "all" || l.actor === actor) && (l.action + l.target).toLowerCase().includes(q.toLowerCase()));
  const paged = usePaged(rows, 25);

  return (
    <>
      <PageHeader title="Activity & audit log" description={`${all.length} most recent events — jobs, resume uploads and extraction, screening, assessments, stage changes and interview scheduling.`} />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search actions" className="bg-card pl-9" />
        </div>
        <FilterSelect value={actor} onChange={setActor} options={opts("All users", [...new Set(all.map((l) => l.actor))])} className="sm:w-48" />
        <FilterSelect
          value={everything ? "all" : "recruitment"}
          onChange={(v) => setEverything(v === "all")}
          options={[
            { value: "recruitment", label: "Recruitment activity" },
            { value: "all", label: "Everything (incl. sign-ins)" },
          ]}
          className="sm:w-56"
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState text={loading ? "Loading activity…" : "No events match."} />
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card shadow-card">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  {["Timestamp", "User", "Action", "Target"].map((h) => (
                    <th key={h} className="px-4 py-3 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {paged.slice.map((l) => (
                  <tr key={l.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{l.at}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Initials name={l.actor} className="size-6 text-[9px]" />
                        {l.actor}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium">{l.action}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {l.candidateId ? (
                        <Link href={`/hr/candidates/${l.candidateId}`} className="hover:text-primary">
                          {l.target}
                        </Link>
                      ) : (
                        l.target
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <Pager {...paged} />
    </>
  );
}
