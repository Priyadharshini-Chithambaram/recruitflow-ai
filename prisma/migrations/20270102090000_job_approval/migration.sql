-- Job approval workflow. Additive only: new columns with defaults, a history table, indexes.

-- Interviewers may be granted permission to approve job postings (off by default).
ALTER TABLE "Interviewer" ADD COLUMN "canApproveJobs" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "Job" ADD COLUMN "approvalStatus" TEXT NOT NULL DEFAULT 'Not submitted';
ALTER TABLE "Job" ADD COLUMN "approverUserId" TEXT;
ALTER TABLE "Job" ADD COLUMN "approvalRequestedById" TEXT;
ALTER TABLE "Job" ADD COLUMN "approvalRequestedAt" TIMESTAMPTZ(3);
ALTER TABLE "Job" ADD COLUMN "approvalDecidedAt" TIMESTAMPTZ(3);
ALTER TABLE "Job" ADD COLUMN "approvalNote" TEXT NOT NULL DEFAULT '';

-- Jobs that were already published before approvals existed stay approved (they keep working);
-- drafts need approval before they go live.
UPDATE "Job" SET "approvalStatus" = 'Approved' WHERE status <> 'Draft';

ALTER TABLE "Job" ADD CONSTRAINT job_approval_status_chk CHECK ("approvalStatus" IN ('Not submitted','Pending','Approved','Changes requested','Rejected'));
-- A live job must be approved; a pending request must name its approver.
ALTER TABLE "Job" ADD CONSTRAINT job_active_needs_approval_chk CHECK (status <> 'Active' OR "approvalStatus" = 'Approved');
ALTER TABLE "Job" ADD CONSTRAINT job_pending_has_approver_chk CHECK ("approvalStatus" <> 'Pending' OR "approverUserId" IS NOT NULL);

ALTER TABLE "Job" ADD CONSTRAINT "Job_approverUserId_fkey" FOREIGN KEY ("approverUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Job" ADD CONSTRAINT "Job_approvalRequestedById_fkey" FOREIGN KEY ("approvalRequestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Job_approverUserId_approvalStatus_idx" ON "Job"("approverUserId", "approvalStatus");

CREATE TABLE "JobApprovalEvent" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "actorId" TEXT,
    "actor" TEXT NOT NULL,
    "approver" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "JobApprovalEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "JobApprovalEvent_jobId_at_idx" ON "JobApprovalEvent"("jobId", "at");
ALTER TABLE "JobApprovalEvent" ADD CONSTRAINT "JobApprovalEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JobApprovalEvent" ADD CONSTRAINT "JobApprovalEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
