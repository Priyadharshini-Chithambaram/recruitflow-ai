"use client";

import { useEffect, useState } from "react";
import { Eye, EyeOff, Loader2, ShieldCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api-client";
import { MIN_PASSWORD } from "@/lib/validation/interviewer";

type Invite = { name: string; email: string; expiresAt: string };
type State = { kind: "loading" } | { kind: "invalid"; message: string } | { kind: "ready"; invite: Invite };

/**
 * Public page reached from the activation email: /activate#token=…
 * The token is read from the URL fragment (never sent to the server in a URL or logged) and then
 * removed from the address bar.
 */
export default function ActivatePage() {
  const [token, setToken] = useState("");
  const [state, setState] = useState<State>({ kind: "loading" });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const t = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
    if (window.location.hash) window.history.replaceState(null, "", window.location.pathname);
    setToken(t);
    if (!t) return setState({ kind: "invalid", message: "This activation link is incomplete. Open the link from your invitation email again." });
    api<Invite>("/api/activation/verify", { body: { token: t } })
      .then((invite) => setState({ kind: "ready", invite }))
      .catch((e) => setState({ kind: "invalid", message: errorMessage(e) }));
  }, []);

  const problems = [
    password.length < MIN_PASSWORD && `At least ${MIN_PASSWORD} characters`,
    !/[A-Za-z]/.test(password) && "At least one letter",
    !/[0-9]/.test(password) && "At least one number",
  ].filter(Boolean) as string[];
  const mismatch = confirm.length > 0 && confirm !== password;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (problems.length) return setError(`Password needs: ${problems.join(", ").toLowerCase()}.`);
    if (password !== confirm) return setError("The passwords don't match.");
    setSaving(true);
    try {
      await api("/api/activation", { body: { token, password, confirmPassword: confirm } });
      window.location.replace("/?activated=1");
    } catch (err) {
      setSaving(false);
      const status = (err as { status?: number }).status;
      if (status === 404 || status === 410) setState({ kind: "invalid", message: errorMessage(err) });
      else setError(errorMessage(err));
    }
  };

  return (
    <main className="grid min-h-screen place-items-center bg-muted/30 p-6">
      <div className="w-full max-w-md rounded-2xl border bg-card p-8 shadow-card">
        <div className="mb-6 flex items-center gap-2 text-primary">
          <ShieldCheck className="size-6" />
          <span className="text-sm font-semibold uppercase tracking-wide">Activate your account</span>
        </div>

        {state.kind === "loading" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking your invitation…
          </p>
        )}

        {state.kind === "invalid" && (
          <div className="space-y-3">
            <p className="flex items-start gap-2 text-sm text-destructive">
              <XCircle className="mt-0.5 size-4 shrink-0" /> {state.message}
            </p>
            <p className="text-sm text-muted-foreground">Ask your HR contact to send you a new invitation. If you already activated your account, sign in instead.</p>
            <Button asChild variant="outline" className="w-full">
              <a href="/">Go to sign in</a>
            </Button>
          </div>
        )}

        {state.kind === "ready" && (
          <form onSubmit={submit} noValidate className="space-y-4" aria-label="Set your password">
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Welcome, {state.invite.name}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                Set a password for <b>{state.invite.email}</b>. This link expires {new Date(state.invite.expiresAt).toLocaleString()}.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pw">New password</Label>
              <div className="relative">
                <Input id="pw" type={show ? "text" : "password"} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} maxLength={200} className="pr-10" />
                <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground">
                  {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {password && problems.length > 0 && <p className="text-xs text-muted-foreground">Needs: {problems.join(", ").toLowerCase()}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pw2">Confirm password</Label>
              <Input id="pw2" type={show ? "text" : "password"} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} maxLength={200} />
              {mismatch && <p className="text-xs text-destructive">The passwords don&apos;t match.</p>}
            </div>
            {error && (
              <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" />} Activate account
            </Button>
          </form>
        )}
      </div>
    </main>
  );
}
