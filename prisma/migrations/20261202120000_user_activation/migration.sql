-- Account activation for staff invited by HR (interviewers)
ALTER TABLE "User" ADD COLUMN "activationTokenHash" TEXT,
ADD COLUMN "activationExpiresAt" TIMESTAMPTZ(3),
ADD COLUMN "activationSentAt" TIMESTAMPTZ(3),
ADD COLUMN "activatedAt" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "User_activationTokenHash_key" ON "User"("activationTokenHash");
