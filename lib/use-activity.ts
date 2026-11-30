"use client";
// Recruitment activity from the server audit log (GET /api/activity). Refetches when jobs or
// applications change in this tab, when the window regains focus, and every 30 seconds.
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client";
import { useDb } from "@/lib/mock/store";

export type ActivityItem = { id: string; at: string; actor: string; action: string; target: string; candidateId: string | null };

export function useActivity(limit: number, all = false) {
  const db = useDb();
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  // changes to jobs/candidates/applications (status, stage, history) usually mean a new audit row
  const key = `${db.jobs.map((j) => j.id + j.status).join()}|${db.candidates.length}|${db.applications.map((a) => a.id + a.stage + a.history.length).join()}`;

  useEffect(() => {
    const load = () => {
      const n = ++seq.current;
      api<ActivityItem[]>(`/api/activity?limit=${limit}${all ? "&all=1" : ""}`).then(
        (r) => n === seq.current && (setItems(r), setError(null), setLoading(false)),
        (e) => n === seq.current && (setError(e instanceof Error ? e.message : "Could not load activity"), setLoading(false)),
      );
    };
    const t = setTimeout(load, 300); // let the server finish the write that changed `key`
    const iv = setInterval(load, 30_000);
    window.addEventListener("focus", load);
    return () => {
      clearTimeout(t);
      clearInterval(iv);
      window.removeEventListener("focus", load);
    };
  }, [key, limit, all]);

  return { items, loading, error };
}
