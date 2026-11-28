"use client";

import { InterviewList } from "@/components/interview-list";

export default function SubmittedFeedbackPage() {
  return (
    <InterviewList
      title="Submitted feedback"
      description="Scorecards you have submitted."
      filter={(i) => i.feedback === "Submitted"}
    />
  );
}
