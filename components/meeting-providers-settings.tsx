"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Copy, Loader2, PlugZap, RefreshCw, ShieldCheck, Unplug, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, Panel } from "@/components/ui-kit";
import { api, errorMessage } from "@/lib/api-client";
import { PROVIDER_FIELDS, type ProviderConfigDTO } from "@/lib/validation/meeting-providers";
import { PROVIDER_LABEL, type ProviderId } from "@/lib/validation/interview";
import { cn } from "@/lib/utils";

const STATUS_TEXT: Record<string, { label: string; cls: string }> = {
  connected: { label: "Connected", cls: "bg-success/10 text-success border-success/25" },
  not_connected: { label: "Not connected", cls: "bg-muted text-muted-foreground border-border" },
  error: { label: "Needs attention", cls: "bg-destructive/10 text-destructive border-destructive/25" },
};

const HELP: Record<ProviderId, string> = {
  google:
    "Create an OAuth client (type: Web application) in Google Cloud Console, enable the Google Calendar API, and add the redirect URI below. Then save the client ID and secret and click Connect to sign in with the Google account that should own the meetings.",
  zoom: "Create a Server-to-Server OAuth app in the Zoom App Marketplace with the meeting:write and user:read scopes. Meetings are created for the host user (email or user ID).",
  teams:
    "Register an app in Microsoft Entra ID with the Calendars.ReadWrite application permission (admin consent), and create a client secret. Meetings are created in the organizer's calendar.",
};

function ProviderCard({ p, onChange }: { p: ProviderConfigDTO; onChange: (next: ProviderConfigDTO) => void }) {
  const defs = PROVIDER_FIELDS[p.provider];
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => setValues(Object.fromEntries(defs.map((f) => [f.key, f.secret ? "" : (p.fields[f.key] ?? "")]))), [p]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = defs.some((f) => (f.secret ? !!values[f.key] : (values[f.key] ?? "") !== (p.fields[f.key] ?? "")));
  const st = STATUS_TEXT[p.status] ?? STATUS_TEXT.not_connected;

  const run = async (what: string, fn: () => Promise<ProviderConfigDTO | void>, ok: string) => {
    setBusy(what);
    try {
      const next = await fn();
      if (next) onChange(next);
      toast.success(ok);
    } catch (e) {
      toast.error(errorMessage(e));
      // the server may have recorded the failure on the provider; re-read it
      api<ProviderConfigDTO[]>("/api/settings/meeting-providers")
        .then((all) => {
          const fresh = all.find((x) => x.provider === p.provider);
          if (fresh) onChange(fresh);
        })
        .catch(() => undefined);
    } finally {
      setBusy(null);
    }
  };

  const save = () => run("save", () => api<ProviderConfigDTO>(`/api/settings/meeting-providers/${p.provider}`, { method: "PUT", body: values }), `${PROVIDER_LABEL[p.provider]} settings saved`);
  const connect = () => {
    if (p.provider === "google") {
      setBusy("connect");
      window.location.href = `/api/settings/meeting-providers/google/authorize`;
      return;
    }
    run("connect", () => api<ProviderConfigDTO>(`/api/settings/meeting-providers/${p.provider}/connect`, { method: "POST" }), `${PROVIDER_LABEL[p.provider]} connected`);
  };
  const test = () => run("test", () => api<ProviderConfigDTO>(`/api/settings/meeting-providers/${p.provider}/test`, { method: "POST" }), `${PROVIDER_LABEL[p.provider]} connection works`);
  const disconnect = () => {
    if (!window.confirm(`Disconnect ${PROVIDER_LABEL[p.provider]}? Stored credentials are deleted, and new interviews will need a manual ${PROVIDER_LABEL[p.provider]} link. Existing meetings are not affected.`)) return;
    run("disconnect", () => api<ProviderConfigDTO>(`/api/settings/meeting-providers/${p.provider}`, { method: "DELETE" }), `${PROVIDER_LABEL[p.provider]} disconnected`);
  };

  return (
    <Panel
      title={PROVIDER_LABEL[p.provider]}
      action={
        <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium", st.cls)}>
          {p.status === "connected" ? <CheckCircle2 className="size-3.5" /> : p.status === "error" ? <XCircle className="size-3.5" /> : null}
          {st.label}
        </span>
      }
    >
      <div className="space-y-4">
        <p className="text-xs text-muted-foreground">{HELP[p.provider]}</p>
        {p.connectedAccount && p.status === "connected" && (
          <p className="text-sm">
            Creating meetings as <b>{p.connectedAccount}</b>
            {p.lastCheckedAt && <span className="text-xs text-muted-foreground"> · checked {new Date(p.lastCheckedAt).toLocaleString()}</span>}
          </p>
        )}
        {p.statusMessage && p.status !== "connected" && <p className="rounded-md border border-destructive/25 bg-destructive/5 p-2 text-xs text-destructive">{p.statusMessage}</p>}
        {p.redirectUri && (
          <Field label="Authorised redirect URI (add this in Google Cloud Console)">
            <div className="flex gap-1.5">
              <Input readOnly value={p.redirectUri} className="font-mono text-xs" />
              <Button type="button" variant="outline" size="icon" aria-label="Copy redirect URI" onClick={() => navigator.clipboard.writeText(p.redirectUri!).then(() => toast.success("Copied"))}>
                <Copy className="size-4" />
              </Button>
            </div>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {defs.map((f) => (
            <Field key={f.key} label={f.label}>
              <Input
                type={f.secret ? "password" : "text"}
                autoComplete="off"
                value={values[f.key] ?? ""}
                placeholder={f.secret ? (p.secretsSet[f.key] ? "•••••••• stored (leave blank to keep)" : "Not set") : (f.placeholder ?? "")}
                onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
              />
            </Field>
          ))}
        </div>
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <ShieldCheck className="size-3.5" /> Secrets are encrypted before they are stored and are never shown again.
        </p>
        <div className="flex flex-wrap justify-end gap-2">
          {p.status === "connected" && (
            <>
              <Button variant="outline" disabled={!!busy} onClick={test}>
                {busy === "test" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />} Test connection
              </Button>
            </>
          )}
          {(p.configured || p.status !== "not_connected") && (
            <Button variant="outline" disabled={!!busy} onClick={disconnect}>
              {busy === "disconnect" ? <Loader2 className="size-4 animate-spin" /> : <Unplug className="size-4" />} Disconnect
            </Button>
          )}
          <Button variant="outline" disabled={!!busy || !dirty} onClick={save}>
            {busy === "save" && <Loader2 className="size-4 animate-spin" />} Save
          </Button>
          <Button disabled={!!busy || dirty || !p.configured} onClick={connect} title={dirty ? "Save your changes first" : !p.configured ? "Fill in and save the credentials first" : undefined}>
            {busy === "connect" ? <Loader2 className="size-4 animate-spin" /> : <PlugZap className="size-4" />} {p.status === "connected" ? "Reconnect" : "Connect"}
          </Button>
        </div>
      </div>
    </Panel>
  );
}

/** HR settings tab: connect Google Meet, Zoom and Microsoft Teams so meetings are created automatically. */
export function MeetingProvidersSettings() {
  const [list, setList] = useState<ProviderConfigDTO[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<ProviderConfigDTO[]>("/api/settings/meeting-providers")
      .then((l) => (setList(l), setError(null)))
      .catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    load();
    // result of the Google OAuth round trip
    const sp = new URLSearchParams(window.location.search);
    if (sp.get("connected") === "google") toast.success("Google Meet connected");
    const err = sp.get("error");
    if (err) toast.error(`Google Meet wasn't connected: ${err}`);
    if (sp.has("connected") || sp.has("error")) {
      sp.delete("connected");
      sp.delete("error");
      window.history.replaceState(null, "", `${window.location.pathname}?${sp}`);
    }
  }, [load]);

  if (error) return <p className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{error}</p>;
  if (!list)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading meeting providers…
      </p>
    );
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        When a provider is connected, scheduling an interview creates the meeting and its link automatically, and rescheduling or cancelling updates it. Without a connection, HR pastes a meeting link when scheduling.
      </p>
      {list.map((p) => (
        <ProviderCard key={p.provider} p={p} onChange={(next) => setList((l) => l!.map((x) => (x.provider === next.provider ? next : x)))} />
      ))}
    </div>
  );
}
