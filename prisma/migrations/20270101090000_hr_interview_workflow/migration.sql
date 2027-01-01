-- HR interview workflow: assignment (self / another HR), responsible HR, notes, one open interview per type.
-- Additive only: new nullable/defaulted columns and indexes; no existing data is changed or removed.

-- The HR user who owns the hiring decision for this interview (by default the HR who scheduled it).
-- NULL on rows created before this migration: the application falls back to createdById, then hostUserId.
ALTER TABLE "Interview" ADD COLUMN "responsibleUserId" TEXT;
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_responsibleUserId_fkey"
  FOREIGN KEY ("responsibleUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Interview_responsibleUserId_status_idx" ON "Interview"("responsibleUserId", "status");

-- Optional notes for the interviewer (internal: never included in candidate emails).
ALTER TABLE "Interview" ADD COLUMN "notes" TEXT NOT NULL DEFAULT '';

-- At most one open (Scheduled) interview of each type per application, also under concurrent requests.
CREATE UNIQUE INDEX "Interview_one_open_per_kind" ON "Interview"("applicationId", "kind") WHERE status = 'Scheduled';
