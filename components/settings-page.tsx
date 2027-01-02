"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useSession as useAuthSession } from "next-auth/react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Field, PageHeader, Panel } from "@/components/ui-kit";
import type { Role } from "@/lib/auth";
import { useSession } from "@/components/session";
import { MeetingProvidersSettings } from "@/components/meeting-providers-settings";

const MIN_PASSWORD = 10;

/** JSON request to our own API; returns the parsed body or throws with the server's message. */
async function send<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, credentials: "same-origin", cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
  return data as T;
}

type Company = { companyName: string; careersUrl: string; currency: string; timeZone: string; updatedAt: string | null; updatedBy: string };

export function SettingsPage({ role }: { role: Role }) {
  const [tab, setTab] = useState("profile");
  // deep link (e.g. back from the Google OAuth consent screen): /hr/settings?tab=meeting-providers
  useEffect(() => {
    if (role === "hr" && new URLSearchParams(window.location.search).get("tab") === "meeting-providers") setTab("meeting-providers");
  }, [role]);
  const u = useSession();
  const { update } = useAuthSession();
  const [p, setP] = useState({ name: u.name, title: u.title });
  const [savingProfile, setSavingProfile] = useState(false);

  const [pw, setPw] = useState({ current: "", next: "", confirm: "" });
  const [showPw, setShowPw] = useState(false);
  const [savingPw, setSavingPw] = useState(false);

  const [company, setCompany] = useState<Company | null>(null);
  const [savingCompany, setSavingCompany] = useState(false);

  const [prefs, setPrefs] = useState<Record<string, boolean>>({
    "New applications": true,
    "Interview reminders": true,
    "Feedback overdue": true,
    "Offer updates": role === "hr",
    "Weekly digest": false,
  });

  useEffect(() => {
    if (role !== "hr") return;
    send<Company>("/api/settings/company", "GET")
      .then(setCompany)
      .catch((e) => toast.error(e instanceof Error ? e.message : "Couldn't load company settings"));
  }, [role]);

  const saveProfile = async () => {
    if (p.name.trim().length < 2) return toast.error("Enter your full name (at least 2 characters).");
    setSavingProfile(true);
    try {
      const saved = await send<{ name: string; title: string }>("/api/me", "PATCH", { name: p.name.trim(), title: p.title.trim() });
      setP({ name: saved.name, title: saved.title });
      await update({ name: saved.name, title: saved.title }); // refresh the header without signing in again
      toast.success("Profile saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save your profile");
    } finally {
      setSavingProfile(false);
    }
  };

  const pwProblem =
    pw.next && pw.next.length < MIN_PASSWORD
      ? `At least ${MIN_PASSWORD} characters.`
      : pw.confirm && pw.confirm !== pw.next
        ? "The two new passwords don't match."
        : pw.next && pw.next === pw.current
          ? "Choose a password different from the current one."
          : null;
  const changePassword = async () => {
    if (!pw.current || !pw.next || !pw.confirm || pwProblem) return;
    setSavingPw(true);
    try {
      await send("/api/me/password", "POST", { currentPassword: pw.current, newPassword: pw.next });
      setPw({ current: "", next: "", confirm: "" });
      toast.success("Password changed. Use the new password next time you sign in.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't change the password");
    } finally {
      setSavingPw(false);
    }
  };

  const saveCompany = async () => {
    if (!company) return;
    if (!company.companyName.trim()) return toast.error("Enter the company name.");
    setSavingCompany(true);
    try {
      const { companyName, careersUrl, currency, timeZone } = company;
      setCompany(await send<Company>("/api/settings/company", "PUT", { companyName, careersUrl, currency, timeZone }));
      toast.success("Company settings saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save company settings");
    } finally {
      setSavingCompany(false);
    }
  };

  const pwType = showPw ? "text" : "password";
  return (
    <>
      <PageHeader title="Settings" description="Manage your account and preferences." />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="mb-4">
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="security">Security</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
          {role === "hr" && <TabsTrigger value="company">Company</TabsTrigger>}
          {role === "hr" && <TabsTrigger value="meeting-providers">Meeting providers</TabsTrigger>}
        </TabsList>

        <TabsContent value="profile">
          <Panel>
            <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <Field label="Full name">
                <Input value={p.name} maxLength={120} onChange={(e) => setP({ ...p, name: e.target.value })} />
              </Field>
              <Field label="Email (sign-in)">
                <Input value={u.email} disabled readOnly />
              </Field>
              <Field label="Job title" className="sm:col-span-2">
                <Input value={p.title} maxLength={120} placeholder="e.g. Talent Acquisition Lead" onChange={(e) => setP({ ...p, title: e.target.value })} />
              </Field>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Your email is your sign-in and can only be changed by an administrator.</p>
            <Button className="mt-6" onClick={saveProfile} disabled={savingProfile}>
              {savingProfile && <Loader2 className="size-4 animate-spin" />} Save changes
            </Button>
          </Panel>
        </TabsContent>

        <TabsContent value="security">
          <Panel title="Change password">
            <form
              className="grid max-w-md gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void changePassword();
              }}
            >
              <Field label="Current password">
                <Input type={pwType} autoComplete="current-password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
              </Field>
              <Field label="New password">
                <Input type={pwType} autoComplete="new-password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
              </Field>
              <Field label="Confirm new password">
                <Input type={pwType} autoComplete="new-password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} />
              </Field>
              <button type="button" className="flex w-fit items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground" onClick={() => setShowPw((s) => !s)}>
                {showPw ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />} {showPw ? "Hide" : "Show"} passwords
              </button>
              {pwProblem ? <p className="text-sm text-destructive">{pwProblem}</p> : <p className="text-xs text-muted-foreground">At least {MIN_PASSWORD} characters. You stay signed in on this device.</p>}
              <Button type="submit" className="w-fit" disabled={savingPw || !pw.current || !pw.next || !pw.confirm || !!pwProblem}>
                {savingPw && <Loader2 className="size-4 animate-spin" />} Change password
              </Button>
            </form>
          </Panel>
        </TabsContent>

        <TabsContent value="notifications">
          <Panel>
            <ul className="max-w-2xl divide-y">
              {Object.entries(prefs).map(([k, v]) => (
                <li key={k} className="flex items-center justify-between py-3">
                  <div>
                    <p className="text-sm font-medium">{k}</p>
                    <p className="text-xs text-muted-foreground">Email and in-app</p>
                  </div>
                  <Switch
                    checked={v}
                    onCheckedChange={(c) => {
                      setPrefs({ ...prefs, [k]: c });
                      toast(`${k} ${c ? "on" : "off"}`);
                    }}
                  />
                </li>
              ))}
            </ul>
          </Panel>
        </TabsContent>

        {role === "hr" && (
          <TabsContent value="company">
            <Panel>
              {!company ? (
                <div className="grid place-items-center py-10 text-muted-foreground">
                  <Loader2 className="size-5 animate-spin" />
                </div>
              ) : (
                <>
                  <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
                    <Field label="Company name">
                      <Input value={company.companyName} maxLength={160} placeholder="e.g. Acme Technologies" onChange={(e) => setCompany({ ...company, companyName: e.target.value })} />
                    </Field>
                    <Field label="Careers page">
                      <Input value={company.careersUrl} maxLength={300} placeholder="e.g. https://careers.example.com" onChange={(e) => setCompany({ ...company, careersUrl: e.target.value })} />
                    </Field>
                    <Field label="Default currency">
                      <Input value={company.currency} maxLength={40} onChange={(e) => setCompany({ ...company, currency: e.target.value })} />
                    </Field>
                    <Field label="Time zone">
                      <Input value={company.timeZone} maxLength={80} onChange={(e) => setCompany({ ...company, timeZone: e.target.value })} />
                    </Field>
                  </div>
                  {company.updatedAt && (
                    <p className="mt-2 text-xs text-muted-foreground">
                      Last saved {new Date(company.updatedAt).toLocaleString()}
                      {company.updatedBy ? ` by ${company.updatedBy}` : ""}.
                    </p>
                  )}
                  <Button className="mt-6" onClick={saveCompany} disabled={savingCompany}>
                    {savingCompany && <Loader2 className="size-4 animate-spin" />} Save company settings
                  </Button>
                </>
              )}
            </Panel>
          </TabsContent>
        )}

        {role === "hr" && (
          <TabsContent value="meeting-providers">
            <MeetingProvidersSettings />
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}
