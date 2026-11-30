import type { NextAuthConfig } from "next-auth";

export type AppRole = "admin" | "hr" | "interviewer";

/**
 * Edge-safe Auth.js config (used by middleware). The Credentials provider, which needs Prisma and
 * bcrypt, is added in ./auth.ts for the Node runtime only.
 */
export const authConfig = {
  pages: { signIn: "/" },
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 }, // 8h working session
  trustHost: true,
  providers: [],
  callbacks: {
    jwt({ token, user, trigger, session }) {
      if (user) {
        const u = user as { id: string; role: AppRole; interviewerId?: string | null; title?: string };
        token.uid = u.id;
        token.role = u.role;
        token.interviewerId = u.interviewerId ?? null;
        token.title = u.title ?? "";
      }
      // After the user edits their profile (Settings), the client calls update({ name, title }) so the
      // header shows the new values without signing in again. Display only: every server check reads the
      // user's current name/role from the database (requireUser), never from these token fields.
      if (trigger === "update" && session && typeof session === "object") {
        const s = session as { name?: unknown; title?: unknown };
        if (typeof s.name === "string" && s.name.trim()) token.name = s.name.trim().slice(0, 120);
        if (typeof s.title === "string") token.title = s.title.trim().slice(0, 120);
      }
      return token;
    },
    session({ session, token }) {
      Object.assign(session.user, {
        id: token.uid as string,
        role: token.role as AppRole,
        interviewerId: (token.interviewerId as string | null) ?? undefined,
        title: (token.title as string) ?? "",
      });
      return session;
    },
  },
} satisfies NextAuthConfig;
