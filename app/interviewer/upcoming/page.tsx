"use client";

import { DEMO_TODAY, InterviewList } from "@/components/interview-list";

export default function UpcomingInterviewsPage() {
  return (
    <InterviewList
      title="Upcoming interviews"
      description="Interviews scheduled from today onward."
      filter={(i) => i.status === "Scheduled" && i.date >= DEMO_TODAY}
    />
  );
}
