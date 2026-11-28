-- AlterTable
ALTER TABLE "Interview" ADD COLUMN     "hostUserId" TEXT,
ALTER COLUMN "interviewerId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Interview_hostUserId_startsAt_idx" ON "Interview"("hostUserId", "startsAt");

-- AddForeignKey
ALTER TABLE "Interview" ADD CONSTRAINT "Interview_hostUserId_fkey" FOREIGN KEY ("hostUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "Interview" ADD CONSTRAINT interview_owner_chk CHECK (("interviewerId" IS NULL) <> ("hostUserId" IS NULL));
ALTER TABLE "Interview" ADD CONSTRAINT interview_host_no_overlap
  EXCLUDE USING gist ("hostUserId" WITH =, tstzrange("startsAt", "endsAt") WITH &&)
  WHERE (status = 'Scheduled' AND "hostUserId" IS NOT NULL);
