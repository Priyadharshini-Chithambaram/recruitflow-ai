-- AlterTable
ALTER TABLE "Candidate" ADD COLUMN     "linkedinNorm" TEXT;

-- CreateIndex
CREATE INDEX "Candidate_linkedinNorm_idx" ON "Candidate"("linkedinNorm");

-- CreateIndex
CREATE INDEX "Candidate_addedAt_idx" ON "Candidate"("addedAt");

-- CreateIndex
CREATE INDEX "Candidate_source_idx" ON "Candidate"("source");
