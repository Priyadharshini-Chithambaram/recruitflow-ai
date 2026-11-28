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
    jwt({ token, user }) {
      if (user) {
        const u = user as { id: string; role: AppRole; interviewerId?: string | null; title?: string };
        token.uid = u.id;
        token.role = u.role;
        token.interviewerId = u.interviewerId ?? null;
        token.title = u.title ?? "";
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
