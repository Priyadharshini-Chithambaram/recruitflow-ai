"use client";
// Client-side auth helpers on top of Auth.js (next-auth). The session is an HttpOnly, signed JWT
// cookie; role checks are enforced on the server (middleware + every API route).
// Candidates never sign in — they use one-time invitation links.
import { signIn, signOut } from "next-auth/react";
import { seedUsers } from "@/lib/mock/seed";
import type { Role, User } from "@/lib/mock/types";

export type { Role };

/**
 * Seeded staff accounts, shown on the sign-in page as quick-fill shortcuts in development only.
 * They still require the password (SEED_DEFAULT_PASSWORD) — nothing is bypassed.
 */
export const demoAccounts: User[] = process.env.NEXT_PUBLIC_SHOW_DEMO_ACCOUNTS === "1" ? seedUsers : [];

export type LoginResult = { ok: true } | { ok: false; error: string };

export async function login(email: string, password: string): Promise<LoginResult> {
  const res = await signIn("credentials", { email, password, redirect: false });
  if (!res || res.error) {
    const code = (res as { code?: string } | undefined)?.code;
    if (code === "rate_limited") return { ok: false, error: "Too many sign-in attempts. Try again in a few minutes." };
    if (code === "locked") return { ok: false, error: "This account is temporarily locked after repeated failed attempts. Try again in 15 minutes." };
    return { ok: false, error: "Incorrect email or password." };
  }
  return { ok: true };
}

export const logout = () => signOut({ redirect: false });
