"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Field, PageHeader, Panel } from "@/components/ui-kit";
import type { Role } from "@/lib/auth";
import { useSession } from "@/components/session";

export function SettingsPage({ role }: { role: Role }) {
  const u = useSession();
  const [p, setP] = useState({ name: u.name, email: u.email, title: u.title });
  const [prefs, setPrefs] = useState<Record<string, boolean>>({
    "New applications": true,
    "Interview reminders": true,
    "Feedback overdue": true,
    "Offer updates": role === "hr",
    "Weekly digest": false,
  });
  const save = () => (p.name.trim() ? toast.success("Settings saved") : toast.error("Name is required"));
  return (
    <>
      <PageHeader title="Settings" description="Manage your account and preferences." />
      <Tabs defaultValue="profile">
        <TabsList className="mb-4">
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="notifications">Notifications</TabsTrigger>
          {role === "hr" && <TabsTrigger value="company">Company</TabsTrigger>}
        </TabsList>
        <TabsContent value="profile">
          <Panel>
            <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
              <Field label="Full name">
                <Input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
              </Field>
              <Field label="Email">
                <Input value={p.email} onChange={(e) => setP({ ...p, email: e.target.value })} />
              </Field>
              <Field label="Job title" className="sm:col-span-2">
                <Input value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} />
              </Field>
            </div>
            <Button className="mt-6" onClick={save}>
              Save changes
            </Button>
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
              <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
                <Field label="Company name">
                  <Input defaultValue="Acme Technologies" />
                </Field>
                <Field label="Careers page">
                  <Input defaultValue="careers.acme.demo" />
                </Field>
                <Field label="Default currency">
                  <Input defaultValue="INR (₹)" />
                </Field>
                <Field label="Time zone">
                  <Input defaultValue="Asia/Kolkata (UTC+5:30)" />
                </Field>
              </div>
              <Button className="mt-6" onClick={save}>
                Save company settings
              </Button>
            </Panel>
          </TabsContent>
        )}
      </Tabs>
    </>
  );
}
