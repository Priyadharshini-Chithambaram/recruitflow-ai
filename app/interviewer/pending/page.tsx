"use client";

import { DEMO_TODAY, InterviewList } from "@/components/interview-list";

export default function PendingFeedbackPage() {
  return (
    <InterviewList
      title="Pending feedback"
      description="Completed interviews still waiting on your scorecard."
      filter={(i) => i.status === "Scheduled" && i.feedback === "Pending" && i.date <= DEMO_TODAY}
    />
  );
}
