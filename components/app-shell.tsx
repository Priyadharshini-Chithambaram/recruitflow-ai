"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Activity,
  Bell,
  BarChart3,
  Briefcase,
  Calendar,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Code2,
  FileSearch,
  FileText,
  Gavel,
  History,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Trophy,
  Upload,
  User,
  UserPlus,
  Users,
  UserCheck,
  Workflow,
  Handshake,
  PanelLeftClose,
  PanelLeft,
  Clock,
  Send,
  MessageSquare,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
import { logout as authLogout, type Role } from "@/lib/auth";
import { useSession as useAuthSession } from "next-auth/react";
import { hydrateRemote, isRemoteReady, resetDemoData, useDb } from "@/lib/mock/store";
import type { User as UserT } from "@/lib/mock/types";
import { SessionContext } from "@/components/session";

type Item = { label: string; slug: string; icon: typeof Bell };
type Group = { title: string; items: Item[] };

const nav: Record<Role, Group[]> = {
  hr: [
    { title: "Overview", items: [{ label: "Dashboard", slug: "dashboard", icon: LayoutDashboard }] },
    {
      title: "Recruitment",
      items: [
        { label: "Jobs", slug: "jobs", icon: Briefcase },
        { label: "Candidates", slug: "candidates", icon: Users },
        { label: "Add Candidate", slug: "candidates/create", icon: UserPlus },
        { label: "Bulk Resume Upload", slug: "candidates/upload", icon: Upload },
        { label: "Recruitment Pipeline", slug: "pipeline", icon: Workflow },
        { label: "Resume Screening", slug: "screening", icon: FileSearch },
      ],
    },
    {
      title: "Assessments",
      items: [
        { label: "Assessments", slug: "assessments", icon: ClipboardCheck },
        { label: "Question Bank", slug: "questions", icon: ClipboardList },
        { label: "Coding Challenges", slug: "coding", icon: Code2 },
        { label: "Skill Validation & Ranking", slug: "rankings", icon: Trophy },
      ],
    },
    {
      title: "Interviews",
      items: [
        { label: "Interview Calendar", slug: "calendar", icon: Calendar },
        { label: "Interviewers", slug: "interviewers", icon: UserCheck },
        { label: "Interview Feedback", slug: "feedback", icon: MessageSquare },
      ],
    },
    {
      title: "Hiring",
      items: [
        { label: "HR Interview & Decisions", slug: "decisions", icon: Gavel },
        { label: "Offers", slug: "offers", icon: Handshake },
        { label: "Reports & Analytics", slug: "reports", icon: BarChart3 },
      ],
    },
    {
      title: "Administration",
      items: [
        { label: "Notifications", slug: "notifications", icon: Bell },
        { label: "Activity & Audit Log", slug: "audit", icon: Activity },
        { label: "Settings", slug: "settings", icon: Settings },
      ],
    },
  ],
  interviewer: [
    {
      title: "Workspace",
      items: [
        { label: "Dashboard", slug: "dashboard", icon: LayoutDashboard },
        { label: "My Interviews", slug: "interviews", icon: CalendarCheck },
        { label: "Upcoming Interviews", slug: "upcoming", icon: Clock },
        { label: "Interview Calendar", slug: "calendar", icon: Calendar },
        { label: "Interview History", slug: "history", icon: History },
      ],
    },
    {
      title: "Evaluation",
      items: [
        { label: "Pending Feedback", slug: "pending", icon: FileText },
        { label: "Submitted Feedback", slug: "submitted", icon: Send },
      ],
    },
    {
      title: "Personal",
      items: [
        { label: "Notifications", slug: "notifications", icon: Bell },
        { label: "My Availability", slug: "availability", icon: Calendar },
        { label: "My Profile", slug: "profile", icon: User },
        { label: "Settings", slug: "settings", icon: Settings },
      ],
    },
  ],
};

export const navLabel = (role: Role, slug: string) =>
  nav[role].flatMap((g) => g.items).find((i) => i.slug === slug)?.label;

function isActive(pathname: string, href: string, all: string[]) {
  if (pathname === href) return true;
  if (!pathname.startsWith(`${href}/`)) return false;
  // Prefer the most specific nav entry (e.g. /hr/candidates/create over /hr/candidates).
  return !all.some((other) => other !== href && other.startsWith(`${href}/`) && (pathname === other || pathname.startsWith(`${other}/`)));
}

function NavList({ role, collapsed, onNavigate }: { role: Role; collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  const base = role === "hr" ? "/hr" : "/interviewer";
  const all = nav[role].flatMap((g) => g.items.map((i) => `${base}/${i.slug}`));
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4 no-scrollbar" aria-label="Main navigation">
      {nav[role].map((g) => (
        <div key={g.title}>
          {!collapsed && (
            <p className="mb-1.5 px-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-sidebar-foreground/50">{g.title}</p>
          )}
          <ul className="space-y-0.5">
            {g.items.map((it) => {
              const href = `${base}/${it.slug}`;
              const active = isActive(pathname, href, all);
              return (
                <li key={it.slug}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    title={it.label}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "group flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors",
                      active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                      collapsed && "justify-center"
                    )}
                  >
                    <it.icon className={cn("size-4 shrink-0", active && "text-sidebar-primary")} />
                    {!collapsed && <span className="truncate">{it.label}</span>}
                    {active && !collapsed && <span className="ml-auto size-1.5 rounded-full bg-sidebar-primary" />}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Brand({ collapsed }: { collapsed?: boolean }) {
  return (
    <Link href="/" className="flex h-16 items-center gap-2.5 border-b border-sidebar-border px-5">
      <div className="grid size-8 place-items-center rounded-lg bg-ai shadow-glow">
        <Sparkles className="size-4 text-primary-foreground" />
      </div>
      {!collapsed && <span className="text-[15px] font-semibold tracking-tight text-sidebar-accent-foreground">TalentFlow</span>}
    </Link>
  );
}

function GlobalSearch({ role, user }: { role: Role; user: UserT }) {
  const db = useDb();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (s.length < 2) return [];
    if (role === "interviewer") {
      return db.interviews
        .filter((i) => i.interviewerId === user.interviewerId)
        .filter((i) => (db.candidates.find((c) => c.id === i.candidateId)?.name ?? "").toLowerCase().includes(s) || i.round.toLowerCase().includes(s))
        .slice(0, 8)
        .map((i) => ({ href: `/interviewer/interviews/${i.id}`, label: db.candidates.find((c) => c.id === i.candidateId)?.name ?? "", hint: `${i.round} · ${i.date}` }));
    }
    return [
      ...db.candidates
        .filter((c) => (c.name + c.email + c.skills.join(" ")).toLowerCase().includes(s))
        .slice(0, 5)
        .map((c) => ({ href: `/hr/candidates/${c.id}`, label: c.name, hint: `Candidate · ${c.stage}` })),
      ...db.jobs.filter((j) => j.title.toLowerCase().includes(s)).slice(0, 3).map((j) => ({ href: `/hr/jobs/${j.id}`, label: j.title, hint: `Job · ${j.status}` })),
      ...db.interviews
        .filter((i) => i.round.toLowerCase().includes(s) || i.interviewer.toLowerCase().includes(s))
        .slice(0, 3)
        .map((i) => ({ href: `/hr/calendar`, label: `${db.candidates.find((c) => c.id === i.candidateId)?.name} · ${i.round}`, hint: `Interview · ${i.date}` })),
    ];
  }, [q, db, role, user.interviewerId]);

  return (
    <div className="relative hidden max-w-md flex-1 sm:block">
      <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={ref}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results[0]) {
            router.push(results[0].href);
            setQ("");
            setOpen(false);
          }
          if (e.key === "Escape") setOpen(false);
        }}
        aria-label="Search"
        placeholder={role === "hr" ? "Search candidates, jobs, interviews…" : "Search your interviews…"}
        className="h-9 w-full rounded-lg border bg-card pl-9 pr-14 text-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
      />
      <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded border bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">Ctrl K</kbd>
      {open && q.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-11 z-30 overflow-hidden rounded-lg border bg-popover shadow-lg">
          {results.length ? (
            results.map((r) => (
              <Link
                key={r.href + r.label}
                href={r.href}
                onClick={() => {
                  setQ("");
                  setOpen(false);
                }}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm hover:bg-muted"
              >
                <span className="truncate font-medium">{r.label}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{r.hint}</span>
              </Link>
            ))
          ) : (
            <p className="px-3 py-3 text-sm text-muted-foreground">No matches for “{q}”.</p>
          )}
        </div>
      )}
    </div>
  );
}

const showDemoTools = process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS === "1";

export function AppShell({ role, children }: { role: Role; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const router = useRouter();
  const db = useDb();
  const { data: authSession, status } = useAuthSession();
  const [dataReady, setDataReady] = useState(isRemoteReady());
  const [loadError, setLoadError] = useState<string | null>(null);
  const signingOut = useRef(false);
  const user: UserT | null = useMemo(() => {
    const u = authSession?.user;
    if (!u?.id) return null;
    return { id: u.id, name: u.name ?? "", email: u.email ?? "", title: u.title ?? "", role: (u.role === "interviewer" ? "interviewer" : "hr") as Role, interviewerId: u.interviewerId };
  }, [authSession]);
  const roleOk = !!user && (user.role === role || authSession?.user.role === "admin");

  // Middleware already blocks unauthenticated / wrong-role page requests on the server;
  // this handles session expiry while the page is open.
  useEffect(() => {
    if (status === "loading" || signingOut.current) return;
    if (!user) {
      toast.error("Please sign in to continue.");
      router.replace(`/?next=${encodeURIComponent(window.location.pathname)}`);
      return;
    }
    if (!roleOk) {
      toast.error(`Signed in as ${user.role === "hr" ? "HR" : "interviewer"} — this page belongs to the ${role === "hr" ? "HR" : "interviewer"} portal.`);
      router.replace(`/${user.role}/dashboard`);
    }
  }, [status, user, roleOk, role, router]);

  useEffect(() => {
    if (!roleOk || dataReady) return;
    hydrateRemote().then(
      () => setDataReady(true),
      (e) => setLoadError(e instanceof Error ? e.message : "Could not load data"),
    );
  }, [roleOk, dataReady]);

  if (!user || !roleOk || !dataReady) {
    return (
      <div className="grid min-h-screen place-items-center bg-background" role="status">
        {loadError ? (
          <div className="text-center text-sm">
            <p className="font-medium">Couldn&apos;t load data from the server.</p>
            <p className="mt-1 text-muted-foreground">{loadError}</p>
            <Button className="mt-3" size="sm" onClick={() => (setLoadError(null), hydrateRemote(true).then(() => setDataReady(true), (e) => setLoadError(String(e?.message ?? e))))}>
              Retry
            </Button>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading your workspace…
          </p>
        )}
      </div>
    );
  }

  const audience = role === "hr" ? "hr" : (user.interviewerId ?? "");
  const unread = db.notifications.filter((n) => n.audience === audience && !n.read).length;
  const logout = async () => {
    signingOut.current = true;
    await authLogout();
    toast("Signed out");
    router.push("/");
    router.refresh();
  };
  const initials = user.name.split(" ").map((s) => s[0]).join("");
  const base = role === "hr" ? "/hr" : "/interviewer";

  const footer = (isCollapsed?: boolean) => (
    <div className="space-y-1 border-t border-sidebar-border p-3">
      {showDemoTools && (
      <button
        onClick={() => setResetOpen(true)}
        className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-sidebar-foreground hover:bg-sidebar-accent", isCollapsed && "justify-center")}
        title="Reset demo data"
      >
        <RotateCcw className="size-4" />
        {!isCollapsed && "Reset demo data"}
      </button>
      )}
      <button
        onClick={logout}
        className={cn("flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-sidebar-foreground hover:bg-sidebar-accent", isCollapsed && "justify-center")}
        title="Sign out"
      >
        <LogOut className="size-4" />
        {!isCollapsed && "Sign out"}
      </button>
    </div>
  );

  return (
    <SessionContext.Provider value={user}>
      <div className="flex min-h-screen bg-background">
        <aside className={cn("sticky top-0 hidden h-screen shrink-0 flex-col bg-sidebar transition-[width] duration-200 md:flex", collapsed ? "w-[72px]" : "w-64")}>
          <Brand collapsed={collapsed} />
          <NavList role={role} collapsed={collapsed} />
          {footer(collapsed)}
        </aside>

        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" className="flex w-72 flex-col gap-0 border-sidebar-border bg-sidebar p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <Brand />
            <NavList role={role} onNavigate={() => setOpen(false)} />
            {footer()}
          </SheetContent>
        </Sheet>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur md:px-6">
            <button className="grid size-10 place-items-center rounded-lg hover:bg-muted md:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu className="size-5" />
            </button>
            <button className="hidden size-9 place-items-center rounded-lg text-muted-foreground hover:bg-muted md:grid" onClick={() => setCollapsed((c) => !c)} aria-label="Toggle sidebar">
              {collapsed ? <PanelLeft className="size-4" /> : <PanelLeftClose className="size-4" />}
            </button>
            <GlobalSearch role={role} user={user} />
            <div className="ml-auto flex items-center gap-2">
              <span className="hidden rounded-full border border-warning/40 bg-warning/10 px-2.5 py-0.5 text-[11px] font-medium text-foreground lg:inline">Demo mode · mock data</span>
              <Link href={`${base}/notifications`} className="relative grid size-9 place-items-center rounded-lg hover:bg-muted" aria-label={`Notifications (${unread} unread)`}>
                <Bell className="size-4" />
                {unread > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-primary px-1 font-mono text-[10px] font-semibold leading-4 text-primary-foreground ring-2 ring-background">
                    {unread > 9 ? "9+" : unread}
                  </span>
                )}
              </Link>
              <div className="flex items-center gap-2.5 pl-1">
                <Avatar className="size-8">
                  <AvatarFallback className="bg-ai text-xs font-semibold text-primary-foreground">{initials}</AvatarFallback>
                </Avatar>
                <div className="hidden leading-tight lg:block">
                  <p className="text-sm font-medium">{user.name}</p>
                  <p className="text-xs text-muted-foreground">{user.title}</p>
                </div>
              </div>
            </div>
          </header>
          <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 animate-in fade-in duration-300 md:p-6 lg:p-8">{children}</main>
        </div>
      </div>

      <AlertDialog open={resetOpen} onOpenChange={setResetOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset demo data?</AlertDialogTitle>
            <AlertDialogDescription>
              This restores the sample records of modules that still run in the browser (candidates, assessments, interviews…) and discards changes made to them here. Data already stored in the database, such as jobs, is not affected.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                resetDemoData();
                toast.success("Demo data reset");
              }}
            >
              Reset data
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SessionContext.Provider>
  );
}
