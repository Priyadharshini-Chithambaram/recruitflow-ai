"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ChevronLeft, ChevronRight, FlaskConical } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-md bg-accent px-2 py-0.5 text-[11px] font-medium text-accent-foreground", className)}>
      {children}
    </span>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{title}</h1>
        {description && <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function FilterBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("mb-4 flex flex-col gap-2 sm:flex-row sm:items-center", className)}>
      {children}
    </div>
  );
}

export function Panel({ title, action, children, className }: { title?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("overflow-hidden rounded-xl border border-border bg-card shadow-card transition-shadow duration-200", className)}>
      {title && (
        <div className="flex items-center justify-between border-b border-border/80 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {action}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

const tones: Record<string, string> = {
  Active: "bg-success/10 text-success border-success/25",
  Selected: "bg-success/10 text-success border-success/25",
  Hired: "bg-success/10 text-success border-success/25",
  Submitted: "bg-success/10 text-success border-success/25",
  Draft: "bg-muted text-muted-foreground border-border",
  Archived: "bg-muted text-muted-foreground border-border",
  Closed: "bg-destructive/10 text-destructive border-destructive/25",
  Rejected: "bg-destructive/10 text-destructive border-destructive/25",
  "On Hold": "bg-warning/10 text-warning border-warning/30",
  Pending: "bg-warning/10 text-warning border-warning/30",
  "Feedback Pending": "bg-warning/10 text-warning border-warning/30",
  "Pending approval": "bg-warning/10 text-warning border-warning/30",
  "Changes requested": "bg-warning/10 text-warning border-warning/30",
  "Approval rejected": "bg-destructive/10 text-destructive border-destructive/25",
  "Not submitted": "bg-muted text-muted-foreground border-border",
  Approved: "bg-success/10 text-success border-success/25",
  "Awaiting Feedback": "bg-warning/10 text-warning border-warning/30",
  New: "bg-info/10 text-info border-info/25",
};

export function StatusBadge({ value }: { value: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium", tones[value] ?? "bg-accent text-accent-foreground border-primary/15")}>
      <span className="size-1.5 rounded-full bg-current" />
      {value}
    </span>
  );
}

export function MatchScore({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
        <div className="h-full rounded-full bg-primary transition-all duration-300" style={{ width: `${value}%` }} />
      </div>
      <span className="font-mono text-xs font-medium tabular-nums text-foreground">{value}%</span>
    </div>
  );
}

export function Initials({ name, className }: { name: string; className?: string }) {
  return (
    <span className={cn("grid size-8 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-accent-foreground", className)}>
      {name.split(" ").map((s) => s[0]).join("")}
    </span>
  );
}

export function FilterSelect({
  value,
  onChange,
  options,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  className?: string;
}) {
  const selected = options.find((o) => o.value === value);
  return (
    <Select value={value || undefined} onValueChange={onChange}>
      <SelectTrigger className={cn("bg-card", className)}>
        <SelectValue placeholder={placeholder}>{selected?.label || placeholder}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export const opts = (all: string, values: string[]) => [{ value: "all", label: all }, ...values.map((v) => ({ value: v, label: v }))];

export function StatCard({ label, value, hint, icon: Icon }: { label: string; value: ReactNode; hint?: string; icon?: LucideIcon }) {
  return (
    <div className="group rounded-xl border border-border bg-card p-4 shadow-card transition-all duration-200 hover:border-primary/25 hover:shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        {Icon && <Icon className="size-4 shrink-0 text-muted-foreground/70 transition-colors duration-200 group-hover:text-primary" />}
      </div>
      <p className="mt-2.5 font-mono text-2xl font-semibold tracking-tight tabular-nums text-foreground">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function EmptyState({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-card px-6 py-12 text-center text-sm text-muted-foreground">
      <p>{text}</p>
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </div>
  );
}

/** Small chip marking data or behaviour that is simulated in this phase. */
export function SimBadge({ label = "Simulated" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-warning/30 bg-warning/10 px-2 py-0.5 text-[10px] font-medium text-foreground">
      <FlaskConical className="size-3" /> {label}
    </span>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Confirm",
  destructive,
  onConfirm,
  children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  children?: ReactNode;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div>{description}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction className={destructive ? "bg-destructive text-white hover:bg-destructive/90" : undefined} onClick={onConfirm}>
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Client-side pagination helper. Resets to page 1 when the row set shrinks. */
export function usePaged<T>(rows: T[], pageSize = 10) {
  const [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  useEffect(() => {
    if (page > pages) setPage(1);
  }, [page, pages]);
  const slice = useMemo(() => rows.slice((page - 1) * pageSize, page * pageSize), [rows, page, pageSize]);
  return { slice, page, pages, setPage, total: rows.length, pageSize };
}

export function Pager({ page, pages, setPage, total, pageSize }: { page: number; pages: number; setPage: (p: number) => void; total: number; pageSize: number }) {
  if (total <= pageSize) return null;
  return (
    <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
      <span>
        Showing {(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} of {total}
      </span>
      <div className="flex items-center gap-1">
        <Button size="icon" variant="outline" className="size-8" disabled={page === 1} onClick={() => setPage(page - 1)} aria-label="Previous page">
          <ChevronLeft className="size-4" />
        </Button>
        <span className="px-2 font-mono">
          {page} / {pages}
        </span>
        <Button size="icon" variant="outline" className="size-8" disabled={page === pages} onClick={() => setPage(page + 1)} aria-label="Next page">
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

export function ScorePill({ value, threshold, suffix = "%" }: { value: number; threshold: number; suffix?: string }) {
  const okay = value >= threshold;
  return (
    <span className={cn("inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-xs font-semibold", okay ? "border-success/30 bg-success/10 text-success" : "border-destructive/30 bg-destructive/10 text-destructive")}>
      {value}
      {suffix}
    </span>
  );
}

export function Field({ label, error, hint, children, className }: { label: string; error?: string | undefined; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="text-sm font-medium text-foreground">{label}</span>
      {children}
      {error ? <span className="block text-xs text-destructive">{error}</span> : hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
    </label>
  );
}

const toneExtra: Record<string, string> = {
  Accepted: "bg-success/10 text-success border-success/25",
  Sent: "bg-info/10 text-info border-info/25",
  Negotiating: "bg-warning/10 text-warning border-warning/30",
  Declined: "bg-destructive/10 text-destructive border-destructive/25",
  "Strong Hire": "bg-success/10 text-success border-success/25",
  Hire: "bg-success/10 text-success border-success/25",
  "No Hire": "bg-destructive/10 text-destructive border-destructive/25",
  "Strong No Hire": "bg-destructive/10 text-destructive border-destructive/25",
  Easy: "bg-success/10 text-success border-success/25",
  Eligible: "bg-success/10 text-success border-success/25",
  Passed: "bg-success/10 text-success border-success/25",
  Completed: "bg-success/10 text-success border-success/25",
  Failed: "bg-destructive/10 text-destructive border-destructive/25",
  Cancelled: "bg-muted text-muted-foreground border-border",
  Expired: "bg-muted text-muted-foreground border-border",
  Scheduled: "bg-info/10 text-info border-info/25",
  Started: "bg-warning/10 text-warning border-warning/30",
  Revoked: "bg-destructive/10 text-destructive border-destructive/25",
  "Auto Submitted": "bg-success/10 text-success border-success/25",
  "Not Started": "bg-muted text-muted-foreground border-border",
  "Not eligible": "bg-muted text-muted-foreground border-border",
  "Not invited": "bg-warning/10 text-warning border-warning/30",
  "Not screened": "bg-muted text-muted-foreground border-border",
  Sending: "bg-info/10 text-info border-info/25",
  Applied: "bg-info/10 text-info border-info/25",
  Offer: "bg-success/10 text-success border-success/25",
  "In Progress": "bg-accent text-accent-foreground border-primary/15",
  Flagged: "bg-warning/10 text-warning border-warning/30",
  Medium: "bg-warning/10 text-warning border-warning/30",
  Hard: "bg-destructive/10 text-destructive border-destructive/25",
  "Pending activation": "bg-warning/10 text-warning border-warning/30",
  Inactive: "bg-muted text-muted-foreground border-border",
};
Object.assign(tones, toneExtra);
