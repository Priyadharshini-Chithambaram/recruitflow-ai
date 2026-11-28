"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { CheckCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui-kit";
import { notificationActions, useDb } from "@/lib/mock/store";
import { relTime } from "@/lib/mock/logic";
import { cn } from "@/lib/utils";

const tone: Record<string, string> = { success: "bg-success", warning: "bg-warning", error: "bg-destructive", info: "bg-info" };

export function NotificationsView({ audience }: { audience: string }) {
  const db = useDb();
  const [tab, setTab] = useState<"all" | "unread">("all");
  const mine = db.notifications.filter((n) => n.audience === audience);
  const rows = mine.filter((n) => tab === "all" || !n.read);
  const unread = mine.filter((n) => !n.read).length;

  return (
    <>
      <PageHeader
        title="Notifications"
        description={`${unread} unread · in-app only (no email is sent in this demo)`}
        actions={
          <Button variant="outline" disabled={!unread} onClick={() => (notificationActions.markAllRead(audience), toast.success("All marked as read"))}>
            <CheckCheck className="size-4" /> Mark all read
          </Button>
        }
      />
      <div className="mb-4 flex gap-2">
        {(["all", "unread"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={cn("rounded-full border px-3 py-1 text-xs font-medium capitalize", tab === t ? "border-primary bg-ai text-primary-foreground" : "bg-card")}>
            {t} {t === "unread" ? `(${unread})` : `(${mine.length})`}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <EmptyState text={tab === "unread" ? "You're all caught up." : "No notifications yet."} />
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-card">
          {rows.map((n) => (
            <li key={n.id} className={cn("flex items-start gap-3 p-4", !n.read && "bg-accent/30")}>
              <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", tone[n.type] ?? "bg-info")} />
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm", !n.read && "font-semibold")}>{n.title}</p>
                <p className="text-sm text-muted-foreground">{n.body}</p>
                <p className="mt-1 font-mono text-[11px] text-muted-foreground">{relTime(n.at)}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {n.link && (
                  <Button size="sm" variant="ghost" asChild onClick={() => notificationActions.markRead(n.id)}>
                    <Link href={n.link}>Open</Link>
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => notificationActions.toggle(n.id)}>
                  {n.read ? "Mark unread" : "Mark read"}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
