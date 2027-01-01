"use client";

import { createContext, useContext } from "react";
import type { User } from "@/lib/mock/types";

/** The signed-in mock user. Provided by AppShell once the demo session has been verified. */
export const SessionContext = createContext<User | null>(null);

export function useSession(): User {
  const u = useContext(SessionContext);
  if (!u) throw new Error("useSession must be used inside AppShell");
  return u;
}

/** Interviewer id of the signed-in user ("" for HR). */
export const useInterviewerId = () => useSession().interviewerId ?? "";

/** Signed-in user as the HR-round rules see it (lib/hr-round.ts): admins keep their admin role. */
export const useViewer = () => {
  const u = useSession();
  return { id: u.id, role: u.isAdmin ? "admin" : u.role, name: u.name };
};
