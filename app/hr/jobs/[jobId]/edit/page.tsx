"use client";

import { use } from "react";
import Link from "next/link";
import { JobForm } from "@/components/job-form";
import { EmptyState } from "@/components/ui-kit";
import { Button } from "@/components/ui/button";
import { sel, useDb } from "@/lib/mock/store";

export default function EditJobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = use(params);
  const db = useDb();
  const job = sel.job(db, jobId);
  if (!job) return <EmptyState text="Job not found." action={<Button asChild variant="outline"><Link href="/hr/jobs">Back to jobs</Link></Button>} />;
  return <JobForm key={job.id} job={job} />;
}
