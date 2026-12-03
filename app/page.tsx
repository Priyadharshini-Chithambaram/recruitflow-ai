"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { getSession } from "next-auth/react";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { login } from "@/lib/auth";

const schema = z.object({
  email: z.string().trim().min(1, "Email is required").email("Enter a valid email"),
  password: z.string().min(1, "Password is required"),
});
type FormValues = z.infer<typeof schema>;

export default function LoginPage() {
  return (
    <Suspense>
      <LoginInner />
    </Suspense>
  );
}

function LoginInner() {
  const params = useSearchParams();
  const [formError, setFormError] = useState<string | null>(null);
  const [redirecting, setRedirecting] = useState(false);
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: params.get("email") ?? "", password: "" } });
  const { register, handleSubmit, formState } = form;
  const busy = formState.isSubmitting || redirecting;

  const onSubmit = async (v: FormValues) => {
    setFormError(null);
    const r = await login(v.email, v.password);
    if (!r.ok) {
      setFormError(r.error);
      return;
    }
    const s = await getSession();
    const role = s?.user?.role ?? "hr";
    const home = role === "interviewer" ? "/interviewer/dashboard" : "/hr/dashboard";
    const next = params.get("next");
    const safeNext = next && next.startsWith(`/${role === "interviewer" ? "interviewer" : "hr"}`) && !next.startsWith("//") ? next : null;
    toast.success(`Signed in as ${s?.user?.name ?? v.email}`);
    // Full page load (not client-side navigation) so the app's session provider starts with the new
    // session; a soft navigation kept the stale "signed out" state and bounced back to this page.
    setRedirecting(true);
    window.location.assign(safeNext ?? home);
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden overflow-hidden bg-hero p-12 text-navy-foreground lg:flex lg:flex-col">
        <div className="absolute inset-0 grid-bg [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
        <div className="relative flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-lg bg-ai shadow-glow">
            <Sparkles className="size-4" />
          </div>
          <span className="text-lg font-semibold tracking-tight">TalentFlow</span>
        </div>
        <div className="relative mt-auto max-w-xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-navy-foreground/15 bg-navy-foreground/5 px-3 py-1 text-xs">
            <Sparkles className="size-3" /> AI-assisted hiring, end to end
          </span>
          <h1 className="mt-6 text-5xl font-semibold leading-[1.05] tracking-tight">
            Hire the right people,<br />
            <span className="text-ai">twice as fast.</span>
          </h1>
          <p className="mt-5 max-w-md text-navy-foreground/70">
            Screen resumes with AI match scores, design structured hiring workflows and run interviews your whole team trusts.
          </p>
          <div className="mt-10 grid max-w-md grid-cols-3 gap-6 border-t border-navy-foreground/10 pt-6">
            {[
              ["48%", "faster time-to-hire"],
              ["3.2k", "candidates screened"],
              ["94%", "interviewer NPS"],
            ].map(([k, v]) => (
              <div key={v}>
                <p className="font-mono text-2xl font-semibold">{k}</p>
                <p className="mt-1 text-xs text-navy-foreground/60">{v}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="grid size-9 place-items-center rounded-lg bg-ai">
              <Sparkles className="size-4 text-primary-foreground" />
            </div>
            <span className="text-lg font-semibold">TalentFlow</span>
          </div>
          <h2 className="text-2xl font-semibold tracking-tight">Welcome back</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">Sign in with your TalentFlow staff account.</p>

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-4" aria-label="Sign in">
            <div className="space-y-1.5">
              <Label htmlFor="email">Work email</Label>
              <Input id="email" type="email" autoComplete="username" aria-invalid={!!formState.errors.email} {...register("email")} />
              {formState.errors.email && <p className="text-xs text-destructive">{formState.errors.email.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!formState.errors.password} {...register("password")} />
              {formState.errors.password && <p className="text-xs text-destructive">{formState.errors.password.message}</p>}
            </div>
            {formError && (
              <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {formError}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : null} {redirecting ? "Signing in…" : "Sign in"}
            </Button>
          </form>

        </div>
      </div>
    </div>
  );
}
