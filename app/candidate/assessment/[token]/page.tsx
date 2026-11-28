import type { Metadata } from "next";
import { CandidatePortal } from "@/components/candidate-portal";

// The invitation token is in the URL: never leak it through the Referer header or search indexing.
export const metadata: Metadata = { title: "Candidate assessment · TalentFlow", referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function CandidateAssessmentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <CandidatePortal token={token} />;
}
