-- Interviewer accounts + activation, interview scheduling history, meeting providers.
-- Additive only: no table or column is dropped and no existing row is deleted.

-- ---------------------------------------------------------------- users / activation
-- Invited accounts have no password until the invitee sets one on /activate.
ALTER TABLE "User" ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE "User" ADD COLUMN "activatedAt" TIMESTAMPTZ(3);
-- Every account that exists today already has a password: treat it as activated.
UPDATE "User" SET "activatedAt" = "createdAt" WHERE "activatedAt" IS NULL AND "passwordHash" IS NOT NULL;
-- An account can only be active once it has a password.
ALTER TABLE "User" ADD CONSTRAINT user_active_password_chk CHECK (NOT "active" OR "passwordHash" IS NOT NULL);

CREATE TABLE "UserActivationToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "usedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "deliveryStatus" TEXT NOT NULL DEFAULT 'Not sent',
    "deliveryError" TEXT,

    CONSTRAINT "UserActivationToken_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "UserActivationToken_tokenHash_key" ON "UserActivationToken"("tokenHash");
CREATE INDEX "UserActivationToken_userId_idx" ON "UserActivationToken"("userId");
-- At most one open (unused, unrevoked) link per account; resending revokes the old one first.
CREATE UNIQUE INDEX "UserActivationToken_one_open_per_user" ON "UserActivationToken"("userId") WHERE "usedAt" IS NULL AND "revokedAt" IS NULL;
ALTER TABLE "UserActivationToken" ADD CONSTRAINT "UserActivationToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserActivationToken" ADD CONSTRAINT activation_delivery_chk CHECK ("deliveryStatus" IN ('Not sent','Sent','Failed'));

-- ---------------------------------------------------------------- interviewers
ALTER TABLE "Interviewer" ADD COLUMN "phone" TEXT NOT NULL DEFAULT '';

-- ---------------------------------------------------------------- interviews
ALTER TABLE "Interview" ADD COLUMN "candidateId" TEXT,
ADD COLUMN "providerMeetingId" TEXT,
ADD COLUMN "providerEventId" TEXT,
ADD COLUMN "meetingStatus" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN "cancelledAt" TIMESTAMPTZ(3),
ADD COLUMN "cancelledById" TEXT,
ADD COLUMN "createdById" TEXT;

-- Backfill the candidate from the application (the column is denormalised for the overlap constraint).
UPDATE "Interview" i SET "candidateId" = a."candidateId" FROM "Application" a WHERE a."id" = i."applicationId" AND i."candidateId" IS NULL;
ALTER TABLE "Interview" ALTER COLUMN "candidateId" SET NOT NULL;

CREATE INDEX "Interview_candidateId_startsAt_idx" ON "Interview"("candidateId", "startsAt");
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Interview" ADD CONSTRAINT interview_meeting_source_chk CHECK ("meetingSource" IN ('none','manual','google','zoom','teams'));
ALTER TABLE "Interview" ADD CONSTRAINT interview_meeting_status_chk CHECK ("meetingStatus" IN ('none','created','updated','cancelled','cancel_failed'));
ALTER TABLE "Interview" ADD CONSTRAINT interview_feedback_chk CHECK ("feedback" IN ('Pending','Submitted'));
ALTER TABLE "Interview" ADD CONSTRAINT interview_mode_chk CHECK ("mode" IN ('Video','Onsite'));

-- A candidate can never hold two overlapping scheduled interviews (race-proof, enforced by Postgres;
-- complements interview_no_overlap for interviewers and interview_host_no_overlap for HR hosts).
ALTER TABLE "Interview" ADD CONSTRAINT interview_candidate_no_overlap
  EXCLUDE USING gist ("candidateId" WITH =, tstzrange("startsAt", "endsAt") WITH &&)
  WHERE (status = 'Scheduled');

CREATE TABLE "InterviewEvent" (
    "id" TEXT NOT NULL,
    "interviewId" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "fromStartsAt" TIMESTAMPTZ(3),
    "toStartsAt" TIMESTAMPTZ(3),
    "actorId" TEXT,
    "actor" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "InterviewEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InterviewEvent_interviewId_at_idx" ON "InterviewEvent"("interviewId", "at");
ALTER TABLE "InterviewEvent" ADD CONSTRAINT "InterviewEvent_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "Interview"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InterviewEvent" ADD CONSTRAINT interview_event_action_chk CHECK ("action" IN ('Scheduled','Rescheduled','Cancelled','Completed','Feedback submitted','Meeting updated'));

-- ---------------------------------------------------------------- feedback
CREATE INDEX "Feedback_interviewerId_idx" ON "Feedback"("interviewerId");
ALTER TABLE "Feedback" ADD CONSTRAINT feedback_overall_chk CHECK ("overall" >= 1 AND "overall" <= 5);

-- ---------------------------------------------------------------- email outbox
ALTER TABLE "EmailOutbox" ADD COLUMN "interviewId" TEXT,
ADD COLUMN "kind" TEXT;
CREATE INDEX "EmailOutbox_interviewId_idx" ON "EmailOutbox"("interviewId");

-- ---------------------------------------------------------------- meeting providers
CREATE TABLE "MeetingProviderConfig" (
    "provider" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "secrets" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'not_connected',
    "statusMessage" TEXT NOT NULL DEFAULT '',
    "connectedAccount" TEXT NOT NULL DEFAULT '',
    "lastCheckedAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedById" TEXT,
    "updatedBy" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "MeetingProviderConfig_pkey" PRIMARY KEY ("provider")
);
ALTER TABLE "MeetingProviderConfig" ADD CONSTRAINT meeting_provider_chk CHECK ("provider" IN ('google','zoom','teams'));
ALTER TABLE "MeetingProviderConfig" ADD CONSTRAINT meeting_provider_status_chk CHECK ("status" IN ('not_connected','connected','error'));
