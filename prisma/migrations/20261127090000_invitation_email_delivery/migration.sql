-- AlterTable
ALTER TABLE "Application" ADD COLUMN     "autoInvite" JSONB;

-- AlterTable
ALTER TABLE "EmailOutbox" ADD COLUMN     "invitationId" TEXT;

-- AlterTable
ALTER TABLE "Invitation" ADD COLUMN     "auto" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "deliveryClaimedAt" TIMESTAMPTZ(3),
ADD COLUMN     "deliveryStatus" TEXT NOT NULL DEFAULT 'Not sent',
ADD COLUMN     "tokenSealed" TEXT;

-- CreateIndex
CREATE INDEX "EmailOutbox_invitationId_idx" ON "EmailOutbox"("invitationId");


-- Backfill delivery state from the existing delivery fields (non-destructive).
UPDATE "Invitation" SET "deliveryStatus" = CASE
  WHEN "lastSentAt" IS NOT NULL THEN 'Sent'
  WHEN "deliveryError" IS NOT NULL THEN 'Failed'
  ELSE 'Not sent' END;

ALTER TABLE "Invitation" ADD CONSTRAINT invitation_delivery_status_chk
  CHECK ("deliveryStatus" IN ('Not sent', 'Sending', 'Sent', 'Failed'));
