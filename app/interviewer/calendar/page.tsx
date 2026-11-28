"use client";

import { PageHeader } from "@/components/ui-kit";
import { InterviewCalendar } from "@/components/interview-calendar";
import { useInterviewerId } from "@/components/session";

export default function InterviewerCalendarPage() {
  const me = useInterviewerId();
  return (
    <>
      <PageHeader title="Interview calendar" description="Your interviews only. HR handles rescheduling and cancellations." />
      <InterviewCalendar interviewerId={me} detailHref={(i) => `/interviewer/interviews/${i.id}`} />
    </>
  );
}
