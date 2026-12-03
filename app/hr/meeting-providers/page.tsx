"use client";

import { Suspense } from "react";
import { MeetingProviderSettings } from "@/components/meeting-provider-settings";

export default function MeetingProvidersRoute() {
  return (
    <Suspense>
      <MeetingProviderSettings />
    </Suspense>
  );
}
