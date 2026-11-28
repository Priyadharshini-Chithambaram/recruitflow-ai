-- Seeded assessments were labelled "AI" although their questions came from the simulated generator.
UPDATE "Assessment" SET "generatedBy" = 'Sample data' WHERE "generatedBy" = 'AI';
ALTER TABLE "Assessment" ALTER COLUMN "generatedBy" SET DEFAULT 'Question bank';
