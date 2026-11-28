"use client";

import { use } from "react";
import { ComingSoon } from "@/components/coming-soon";
import { navLabel } from "@/components/app-shell";

export default function InterviewerCatchAllPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const resolvedParams = use(params);
  const slug = resolvedParams.slug?.[0] ?? "";
  return <ComingSoon title={navLabel("interviewer", slug) ?? "Page"} />;
}
