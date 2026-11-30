-- AlterTable
ALTER TABLE "Application" ADD COLUMN     "assessmentResets" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "inviteResends" INTEGER NOT NULL DEFAULT 0;
