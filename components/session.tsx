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
