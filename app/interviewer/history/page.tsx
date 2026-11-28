"use client";

import { DEMO_TODAY, InterviewList } from "@/components/interview-list";

export default function InterviewHistoryPage() {
  return (
    <InterviewList
      title="Interview history"
      description="Past, completed and cancelled interviews."
      filter={(i) => i.status !== "Scheduled" || i.date < DEMO_TODAY}
    />
  );
}
