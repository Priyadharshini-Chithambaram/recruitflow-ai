-- AlterTable
ALTER TABLE "Challenge" ADD COLUMN     "jobId" TEXT,
ADD COLUMN     "solution" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'library';

-- CreateIndex
CREATE INDEX "Challenge_jobId_idx" ON "Challenge"("jobId");

-- AddForeignKey
ALTER TABLE "Challenge" ADD CONSTRAINT "Challenge_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;
