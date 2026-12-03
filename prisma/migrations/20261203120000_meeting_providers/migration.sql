-- AlterTable
ALTER TABLE "Interview" ADD COLUMN     "providerMeetingId" TEXT,
ADD COLUMN     "providerEventId" TEXT,
ADD COLUMN     "meetingStatus" TEXT NOT NULL DEFAULT 'none';

-- CreateTable
CREATE TABLE "MeetingProviderConfig" (
    "provider" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "secrets" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'not_connected',
    "statusMessage" TEXT NOT NULL DEFAULT '',
    "connectedAccount" TEXT NOT NULL DEFAULT '',
    "lastCheckedAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "MeetingProviderConfig_pkey" PRIMARY KEY ("provider")
);

ALTER TABLE "MeetingProviderConfig" ADD CONSTRAINT meeting_provider_chk CHECK (provider IN ('google','zoom','teams'));
ALTER TABLE "MeetingProviderConfig" ADD CONSTRAINT meeting_provider_status_chk CHECK (status IN ('not_connected','connected','error'));
ALTER TABLE "Interview" ADD CONSTRAINT interview_meeting_status_chk CHECK ("meetingStatus" IN ('none','created','updated','cancelled','cancel_failed'));
