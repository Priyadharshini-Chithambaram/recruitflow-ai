"use client";

import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui-kit";
import { InterviewCalendar } from "@/components/interview-calendar";
import { ScheduleInterviewDialog } from "@/components/schedule-dialog";

export default function CalendarPage() {
  const [kind, setKind] = useState<"Technical" | "HR" | null>(null);
  return (
    <>
      <PageHeader
        title="Interview calendar"
        description="All scheduled interviews. Click one to open its meeting link, reschedule or cancel; the candidate and interviewer are emailed about every change."
        actions={
          <>
            <Button variant="outline" onClick={() => setKind("HR")}>
              <CalendarPlus className="size-4" /> HR interview
            </Button>
            <Button onClick={() => setKind("Technical")}>
              <CalendarPlus className="size-4" /> Technical interview
            </Button>
          </>
        }
      />
      <InterviewCalendar canManage detailHref={(i) => `/hr/candidates/${i.candidateId}?app=${i.applicationId}`} />
      {kind && <ScheduleInterviewDialog open={!!kind} onOpenChange={(o) => !o && setKind(null)} kind={kind} />}
    </>
  );
}
