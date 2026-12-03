"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CheckCircle2, Loader2, Sparkles, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, errorMessage } from "@/lib/api-client";

const MIN_PASSWORD = 10;

export default function ActivatePage() {
  return (
    <Suspense>
      <ActivateInner />
    </Suspense>
  );
}

type State = { kind: "checking" } | { kind: "invalid"; error: string } | { kind: "form"; name: string; email: string } | { kind: "done"; email: string };

function ActivateInner() {
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<State>({ kind: "checking" });
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      setState({ kind: "invalid", error: "This activation link is incomplete. Open the link from your invitation email." });
      return;
    }
    api<{ name: string; email: string }>(`/api/activation?token=${encodeURIComponent(token)}`)
      .then((r) => setState({ kind: "form", ...r }))
      .catch((e) => setState({ kind: "invalid", error: errorMessage(e) }));
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_PASSWORD) return setError(`Password must be at least ${MIN_PASSWORD} characters.`);
    if (password !== confirm) return setError("Passwords do not match.");
    setBusy(true);
    try {
      const r = await api<{ email: string }>("/api/activation", { body: { token, password, confirmPassword: confirm } });
      setState({ kind: "done", email: r.email });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <div className="w-full max-w-md rounded-xl border bg-card p-8 shadow-card">
        <div className="mb-6 flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-lg bg-ai">
            <Sparkles className="size-4 text-primary-foreground" />
          </div>
          <span className="text-lg font-semibold">TalentFlow</span>
        </div>

        {state.kind === "checking" && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Checking your activation link…
          </p>
        )}

        {state.kind === "invalid" && (
          <div className="space-y-4">
            <h1 className="flex items-center gap-2 text-xl font-semibold">
              <XCircle className="size-5 text-destructive" /> Link not valid
            </h1>
            <p className="text-sm text-muted-foreground">{state.error}</p>
            <Button variant="outline" className="w-full" onClick={() => window.location.assign("/")}>
              Go to sign in
            </Button>
          </div>
        )}

        {state.kind === "form" && (
          <>
            <h1 className="text-2xl font-semibold tracking-tight">Activate your account</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Welcome, {state.name}. Create a password for <strong className="text-foreground">{state.email}</strong>.
            </p>
            <form onSubmit={submit} noValidate className="mt-6 space-y-4" aria-label="Create password">
              <input type="email" autoComplete="username" value={state.email} readOnly hidden />
              <div className="space-y-1.5">
                <Label htmlFor="password">New password</Label>
                <Input id="password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                <p className="text-xs text-muted-foreground">At least {MIN_PASSWORD} characters.</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm">Confirm password</Label>
                <Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </div>
              {error && (
                <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={busy}>
                {busy && <Loader2 className="size-4 animate-spin" />} Activate account
              </Button>
            </form>
          </>
        )}

        {state.kind === "done" && (
          <div className="space-y-4">
            <h1 className="flex items-center gap-2 text-xl font-semibold">
              <CheckCircle2 className="size-5 text-success" /> Account activated
            </h1>
            <p className="text-sm text-muted-foreground">
              Your password is set. Sign in with <strong className="text-foreground">{state.email}</strong> and your new password.
            </p>
            <Button className="w-full" onClick={() => window.location.assign(`/?email=${encodeURIComponent(state.email)}`)}>
              Go to sign in
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
