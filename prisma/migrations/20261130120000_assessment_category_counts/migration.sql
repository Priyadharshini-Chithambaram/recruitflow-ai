-- Custom number of questions per assessment category (job default + per assessment)
ALTER TABLE "Job" ADD COLUMN "assessmentCounts" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "Assessment" ADD COLUMN "counts" JSONB NOT NULL DEFAULT '{}';
