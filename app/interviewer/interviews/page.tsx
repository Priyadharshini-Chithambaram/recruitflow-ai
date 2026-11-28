"use client";

import { InterviewList } from "@/components/interview-list";

export default function MyInterviewsPage() {
  return (
    <InterviewList
      title="My interviews"
      description="Every interview assigned to you."
      filter={(i) => Boolean(i.id)}
    />
  );
}
