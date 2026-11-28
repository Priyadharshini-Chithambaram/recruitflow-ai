"use client";

import { NotificationsView } from "@/components/notifications-view";
import { useInterviewerId } from "@/components/session";

export default function InterviewerNotificationsPage() {
  const id = useInterviewerId();
  return id ? <NotificationsView audience={id} /> : null;
}
