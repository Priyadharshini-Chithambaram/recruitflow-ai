-- AlterTable
ALTER TABLE "Challenge" ADD COLUMN     "entry" TEXT;

-- CreateTable
CREATE TABLE "OrgSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "companyName" TEXT NOT NULL DEFAULT '',
    "careersUrl" TEXT NOT NULL DEFAULT '',
    "currency" TEXT NOT NULL DEFAULT 'INR (₹)',
    "timeZone" TEXT NOT NULL DEFAULT 'Asia/Kolkata (UTC+5:30)',
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedBy" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "OrgSettings_pkey" PRIMARY KEY ("id")
);
