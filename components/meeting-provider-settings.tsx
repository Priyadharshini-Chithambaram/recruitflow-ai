"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { CheckCircle2, CircleSlash, KeyRound, Loader2, PlugZap, ShieldCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Field, PageHeader, Panel } from "@/components/ui-kit";
import { api, errorMessage } from "@/lib/api-client";
import { PROVIDER_FIELDS, PROVIDER_HELP, type ProviderId, type ProviderView } from "@/lib/validation/meeting-providers";
import { cn } from "@/lib/utils";

const STATUS: Record<ProviderView["status"], { label: string; cls: string; icon: typeof CheckCircle2 }> = {
  connected: { label: "Connected", cls: "border-success/30 bg-success/10 text-success", icon: CheckCircle2 },
  not_connected: { label: "Not Connected", cls: "border-border bg-muted text-muted-foreground", icon: CircleSlash },
  error: { label: "Configuration Error", cls: "border-destructive/30 bg-destructive/10 text-destructive", icon: XCircle },
};

export function MeetingProviderSettings() {
  const [list, setList] = useState<ProviderView[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const params = useSearchParams();
  const router = useRouter();
  const handled = useRef(false);

  useEffect(() => {
    api<ProviderView[]>("/api/settings/meeting-providers")
      .then(setList)
      .catch((e) => setLoadError(errorMessage(e)));
  }, []);

  // Result of the Google OAuth round trip (?provider=google&connected=… | &error=…).
  useEffect(() => {
    if (handled.current) return;
    const connected = params.get("connected");
    const error = params.get("error");
    if (!connected && !error) return;
    handled.current = true;
    if (connected) toast.success(`Google Meet connected as ${connected}`);
    if (error) toast.error(error);
    router.replace(`/hr/meeting-providers${params.get("provider") ? `?provider=${params.get("provider")}` : ""}`);
  }, [params, router]);

  const focus = params.get("provider") as ProviderId | null;
  const replace = (v: ProviderView) => setList((l) => l?.map((x) => (x.id === v.id ? v : x)) ?? l);

  return (
    <>
      <PageHeader
        title="Meeting Provider Settings"
        description="Connect the company's Google Meet, Zoom and Microsoft Teams accounts once. When HR schedules an interview, TalentFlow creates the meeting through the selected provider and emails the link."
      />
      <p className="mb-5 flex items-start gap-2 rounded-lg border bg-muted/30 p-3 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
        Credentials are encrypted on the server and are never sent back to the browser. A saved secret shows as “Saved” and can be replaced, but is never displayed again. Only providers that are enabled and connected can be selected when scheduling.
      </p>
      {loadError ? (
        <Panel>
          <p className="text-sm text-destructive">{loadError}</p>
        </Panel>
      ) : !list ? (
        <div className="grid place-items-center py-16 text-muted-foreground">
          <Loader2 className="size-5 animate-spin" />
        </div>
      ) : (
        <div className="space-y-5">
          {list.map((p) => (
            <ProviderCard key={p.id} p={p} onChange={replace} highlight={focus === p.id} />
          ))}
        </div>
      )}
    </>
  );
}

function ProviderCard({ p, onChange, highlight }: { p: ProviderView; onChange: (v: ProviderView) => void; highlight: boolean }) {
  const blank = () => Object.fromEntries(PROVIDER_FIELDS[p.id].map((f) => [f.key, f.secret ? "" : (p.values[f.key] ?? "")]));
  const [values, setValues] = useState<Record<string, string>>(blank);
  const [busy, setBusy] = useState<null | "save" | "test" | "toggle">(null);
  /** secret fields the user chose to replace (a saved secret is otherwise shown masked, read-only) */
  const [replacing, setReplacing] = useState<Record<string, boolean>>({});
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (highlight) ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [highlight]);

  const dirty = PROVIDER_FIELDS[p.id].some((f) => (f.secret ? values[f.key] !== "" : values[f.key] !== (p.values[f.key] ?? "")));
  const missing = PROVIDER_FIELDS[p.id].filter((f) => (f.secret ? !values[f.key] && !p.secretsSet[f.key] : !values[f.key]?.trim())).map((f) => f.label);
  const st = STATUS[p.status];

  const save = async () => {
    setBusy("save");
    try {
      const v = await api<ProviderView>(`/api/settings/meeting-providers/${p.id}`, { method: "PUT", body: { values } });
      // A secret that was typed in must come back as stored; otherwise say so instead of silently losing it.
      const lost = PROVIDER_FIELDS[p.id].filter((f) => f.secret && values[f.key] && !v.secretsSet[f.key]).map((f) => f.label);
      onChange(v);
      setValues(Object.fromEntries(PROVIDER_FIELDS[p.id].map((f) => [f.key, f.secret ? "" : (v.values[f.key] ?? "")])));
      setReplacing({});
      if (lost.length) toast.error(`${lost.join(", ")} could not be saved. Please enter it again.`);
      else toast.success(`${p.label} configuration saved`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const test = async () => {
    setBusy("test");
    try {
      const v = await api<ProviderView>(`/api/settings/meeting-providers/${p.id}/test`, { method: "POST", body: {} });
      onChange(v);
      if (v.status === "connected") toast.success(`${p.label}: ${v.statusMessage}`);
      else toast.error(`${p.label}: ${v.statusMessage}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const toggle = async (enabled: boolean) => {
    setBusy("toggle");
    try {
      const v = await api<ProviderView>(`/api/settings/meeting-providers/${p.id}`, { method: "PUT", body: { enabled, values: {} } });
      onChange(v);
      toast.success(`${p.label} ${enabled ? "enabled" : "disabled"}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={ref} className={cn("scroll-mt-20 rounded-xl", highlight && "ring-2 ring-primary/50")}>
      <Panel
        title={p.label}
        action={
          <div className="flex items-center gap-3">
            <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold", st.cls)}>
              <st.icon className="size-3" /> {st.label}
            </span>
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              {p.enabled ? "Enabled" : "Disabled"}
              <Switch checked={p.enabled} disabled={busy !== null} onCheckedChange={toggle} aria-label={`Enable ${p.label}`} />
            </label>
          </div>
        }
      >
        <p className="mb-4 max-w-3xl text-xs text-muted-foreground">{PROVIDER_HELP[p.id]}</p>
        <div className="grid max-w-3xl gap-4 sm:grid-cols-2">
          {PROVIDER_FIELDS[p.id].map((f) => (
            <Field key={f.key} label={f.label} className={f.key === "redirectUri" ? "sm:col-span-2" : undefined}>
              {f.secret && p.secretsSet[f.key] && !replacing[f.key] ? (
                // Saved secrets are never sent back to the browser: show that one is stored, masked.
                <div className="flex items-center gap-2">
                  <Input type="password" readOnly value="••••••••••••••••" aria-label={`${f.label} (saved)`} className="font-mono text-xs bg-muted/40" />
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-[11px] font-semibold text-success">
                    <CheckCircle2 className="size-3" /> Saved
                  </span>
                  <Button type="button" size="sm" variant="outline" onClick={() => setReplacing({ ...replacing, [f.key]: true })}>
                    Replace
                  </Button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <Input
                    type={f.secret ? "password" : "text"}
                    autoComplete={f.secret ? "new-password" : "off"}
                    spellCheck={false}
                    autoFocus={f.secret && replacing[f.key]}
                    value={values[f.key] ?? ""}
                    placeholder={f.secret ? (p.secretsSet[f.key] ? "Enter the new secret" : "Not set") : f.placeholder}
                    onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                    className="font-mono text-xs"
                  />
                  {f.secret && replacing[f.key] && (
                    <Button type="button" size="sm" variant="ghost" onClick={() => (setReplacing({ ...replacing, [f.key]: false }), setValues({ ...values, [f.key]: "" }))}>
                      Keep saved
                    </Button>
                  )}
                </div>
              )}
              {f.secret && <p className="mt-1 text-[11px] text-muted-foreground">{p.secretsSet[f.key] ? "Stored encrypted on the server. It is never shown again for security." : "Stored encrypted on the server after you save."}</p>}
              {f.help && <p className="mt-1 text-[11px] text-muted-foreground">{f.help}</p>}
            </Field>
          ))}
        </div>

        <dl className="mt-4 grid max-w-3xl gap-x-6 gap-y-1 text-xs sm:grid-cols-[auto_1fr]">
          {p.oauth && (
            <>
              <dt className="text-muted-foreground">Google account authorization</dt>
              <dd className="font-medium">{p.authorized ? `Authorized${p.connectedAccount ? ` (${p.connectedAccount})` : ""}` : "Not authorized"}</dd>
            </>
          )}
          {!p.oauth && p.connectedAccount && (
            <>
              <dt className="text-muted-foreground">Meetings created as</dt>
              <dd className="font-medium">{p.connectedAccount}</dd>
            </>
          )}
          {p.statusMessage && (
            <>
              <dt className="text-muted-foreground">Status</dt>
              <dd className={cn(p.status === "error" && "text-destructive")}>{p.statusMessage}</dd>
            </>
          )}
          {p.lastCheckedAt && (
            <>
              <dt className="text-muted-foreground">Last checked</dt>
              <dd>{new Date(p.lastCheckedAt).toLocaleString()}</dd>
            </>
          )}
          {p.updatedAt && (
            <>
              <dt className="text-muted-foreground">Last saved</dt>
              <dd>
                {new Date(p.updatedAt).toLocaleString()}
                {p.updatedBy ? ` by ${p.updatedBy}` : ""}
              </dd>
            </>
          )}
        </dl>
        {p.status === "connected" && !p.enabled && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning-foreground">
            <span>Connected, but currently disabled — turn it on to make {p.label} selectable when scheduling.</span>
            <Button type="button" size="sm" variant="outline" disabled={busy !== null} onClick={() => toggle(true)}>
              {busy === "toggle" && <Loader2 className="size-3.5 animate-spin" />} Enable {p.label}
            </Button>
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-2">
          <Button onClick={save} disabled={busy !== null || !dirty}>
            {busy === "save" && <Loader2 className="size-4 animate-spin" />} Save Configuration
          </Button>
          {p.oauth && (
            <Button
              variant="outline"
              disabled={busy !== null || dirty || !p.configured}
              title={dirty ? "Save the configuration first" : !p.configured ? `Fill in ${missing.join(", ")} and save first` : undefined}
              onClick={() => (window.location.href = `/api/settings/meeting-providers/${p.id}/authorize`)}
            >
              <KeyRound className="size-4" /> {p.authorized ? "Reconnect" : "Connect"} / Authorize
            </Button>
          )}
          <Button variant="outline" onClick={test} disabled={busy !== null || dirty || !p.configured} title={dirty ? "Save the configuration first" : undefined}>
            {busy === "test" ? <Loader2 className="size-4 animate-spin" /> : <PlugZap className="size-4" />} Test Connection
          </Button>
        </div>
        {(dirty || !p.configured) && (
          <p className="mt-2 text-[11px] text-muted-foreground">{dirty ? "You have unsaved changes." : `Missing: ${missing.join(", ")}.`}</p>
        )}
      </Panel>
    </div>
  );
}
