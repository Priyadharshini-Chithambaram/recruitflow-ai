import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: { id: string; role: "admin" | "hr" | "interviewer"; interviewerId?: string; title: string } & DefaultSession["user"];
  }
}
