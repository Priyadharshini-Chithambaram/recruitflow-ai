import { AppShell } from "@/components/app-shell";

export default function InterviewerLayout({ children }: { children: React.ReactNode }) {
  return <AppShell role="interviewer">{children}</AppShell>;
}
