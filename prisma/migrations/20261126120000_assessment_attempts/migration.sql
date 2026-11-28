-- AlterTable
ALTER TABLE "Invitation" ADD COLUMN     "createdById" TEXT,
ADD COLUMN     "deliveryError" TEXT,
ADD COLUMN     "durationMin" INTEGER,
ADD COLUMN     "lastSentAt" TIMESTAMPTZ(3),
ADD COLUMN     "revokedAt" TIMESTAMPTZ(3),
ADD COLUMN     "revokedReason" TEXT,
ADD COLUMN     "sendCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "AssessmentAttempt" (
    "id" TEXT NOT NULL,
    "invitationId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'In Progress',
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deadlineAt" TIMESTAMPTZ(3) NOT NULL,
    "durationMin" INTEGER NOT NULL,
    "lastActivityAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMPTZ(3),
    "questionIds" TEXT[],
    "challengeIds" TEXT[],
    "answers" JSONB NOT NULL DEFAULT '{}',
    "code" JSONB NOT NULL DEFAULT '{}',
    "flagged" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "currentIndex" INTEGER NOT NULL DEFAULT 0,
    "passScore" INTEGER NOT NULL,
    "obtainedMarks" DOUBLE PRECISION,
    "maxMarks" INTEGER,
    "percentage" INTEGER,
    "passed" BOOLEAN,
    "categoryScores" JSONB,
    "correctCount" INTEGER,
    "incorrectCount" INTEGER,
    "unansweredCount" INTEGER,
    "scoringError" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AssessmentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssessmentAttempt_invitationId_key" ON "AssessmentAttempt"("invitationId");

-- CreateIndex
CREATE INDEX "AssessmentAttempt_status_deadlineAt_idx" ON "AssessmentAttempt"("status", "deadlineAt");

-- CreateIndex
CREATE INDEX "AssessmentAttempt_assessmentId_idx" ON "AssessmentAttempt"("assessmentId");

-- CreateIndex
CREATE INDEX "AssessmentAttempt_applicationId_idx" ON "AssessmentAttempt"("applicationId");

-- CreateIndex
CREATE INDEX "Invitation_assessmentId_status_idx" ON "Invitation"("assessmentId", "status");

-- AddForeignKey
ALTER TABLE "AssessmentAttempt" ADD CONSTRAINT "AssessmentAttempt_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "Invitation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAttempt" ADD CONSTRAINT "AssessmentAttempt_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAttempt" ADD CONSTRAINT "AssessmentAttempt_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "Application"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssessmentAttempt" ADD CONSTRAINT "AssessmentAttempt_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "Assessment"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ── Invitation lifecycle ─────────────────────────────────────────────────────
-- "Submitted" is now "Completed"; "Sent" means delivery was confirmed by the mail transport.
ALTER TABLE "Invitation" DROP CONSTRAINT invitation_status_chk;
UPDATE "Invitation" SET "status" = 'Completed' WHERE "status" = 'Submitted';
-- Attempts started in the old browser-only portal have no server attempt to resume.
UPDATE "Invitation" SET "status" = 'Expired', "revokedReason" = 'Started in the browser-only portal before server attempts existed'
WHERE "status" = 'Started';
-- Keep only the newest open invitation per application + assessment before adding the guard.
UPDATE "Invitation" i SET "status" = 'Expired', "revokedReason" = 'Superseded by a newer invitation'
WHERE i."status" IN ('Pending', 'Sent')
  AND EXISTS (SELECT 1 FROM "Invitation" n WHERE n."applicationId" = i."applicationId" AND n."assessmentId" = i."assessmentId"
              AND n."status" IN ('Pending', 'Sent') AND (n."sentAt", n."id") > (i."sentAt", i."id"));

ALTER TABLE "Invitation" ADD CONSTRAINT invitation_status_chk
  CHECK ("status" IN ('Pending', 'Sent', 'Started', 'Completed', 'Expired', 'Revoked'));
-- At most one open invitation per application and assessment (concurrent invites → unique violation → 409).
CREATE UNIQUE INDEX "invitation_one_open" ON "Invitation" ("applicationId", "assessmentId")
  WHERE "status" IN ('Pending', 'Sent', 'Started');

ALTER TABLE "AssessmentAttempt" ADD CONSTRAINT attempt_status_chk
  CHECK ("status" IN ('In Progress', 'Submitted', 'Auto Submitted', 'Expired'));
ALTER TABLE "AssessmentAttempt" ADD CONSTRAINT attempt_deadline_chk CHECK ("deadlineAt" > "startedAt");
