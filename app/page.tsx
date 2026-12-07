"use client";

import { Suspense, useState } from "react";
import Image from "next/image";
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
import { ThemeToggle } from "@/components/theme-toggle";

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
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: { email: "", password: "" } });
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
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-hero p-12 text-white lg:flex lg:flex-col">
        <Image
          src="/login-hero.jpg"
          alt="Recruitment team reviewing candidate profiles"
          fill
          priority
          sizes="(min-width: 1024px) 52vw, 100vw"
          className="object-cover object-center"
        />
        <div
          className="absolute inset-0 bg-gradient-to-b from-[#2b0514]/70 via-[#2b0514]/20 to-[#1a040d]/90"
          aria-hidden="true"
        />
        <div className="relative flex items-center gap-2.5">
          <div className="grid size-9 place-items-center rounded-lg bg-primary/90 ring-1 ring-white/25 backdrop-blur-xs">
            <Sparkles className="size-4 text-white" />
          </div>
          <span className="text-lg font-semibold tracking-tight text-white drop-shadow-xs">TalentFlow</span>
        </div>
        <div className="relative mt-auto max-w-md">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight text-white">
            Recruitment &amp; Assessment Portal
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-white/85">
            Manage job requisitions, screen resumes, administer technical assessments, and track candidate rankings in one place.
          </p>
        </div>
      </div>

      <div className="relative flex items-center justify-center bg-background p-6 sm:p-12">
        <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Sparkles className="size-4" />
            </div>
            <span className="text-lg font-semibold tracking-tight">TalentFlow</span>
          </div>

          <h2 className="text-2xl font-semibold tracking-tight text-foreground">Sign in</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">Enter your staff credentials to access your portal.</p>

          <form onSubmit={handleSubmit(onSubmit)} noValidate className="mt-6 space-y-4" aria-label="Sign in">
            <div className="space-y-1.5">
              <Label htmlFor="email">Work email</Label>
              <Input id="email" type="email" autoComplete="username" placeholder="name@company.com" aria-invalid={!!formState.errors.email} {...register("email")} />
              {formState.errors.email && <p className="text-xs text-destructive">{formState.errors.email.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" type="password" autoComplete="current-password" placeholder="Enter your password" aria-invalid={!!formState.errors.password} {...register("password")} />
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
