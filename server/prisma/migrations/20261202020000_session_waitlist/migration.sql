-- CreateEnum
CREATE TYPE "WaitlistStatus" AS ENUM ('WAITING', 'PROMOTED', 'REMOVED');

-- CreateTable
CREATE TABLE "SessionWaitlistEntry" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "attendeeName" TEXT NOT NULL,
    "attendeeEmail" TEXT NOT NULL,
    "ticketTier" "TicketTier" NOT NULL DEFAULT 'SESSION_ONLY',
    "ticketPriceInr" INTEGER NOT NULL DEFAULT 100,
    "note" TEXT,
    "status" "WaitlistStatus" NOT NULL DEFAULT 'WAITING',
    "promotedRegistrationId" UUID,
    "promotedAt" TIMESTAMPTZ(6),
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "SessionWaitlistEntry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SessionWaitlistEntry_ticketPriceInr_check" CHECK ("ticketPriceInr" IN (100, 200, 300))
);

-- CreateIndex
CREATE UNIQUE INDEX "SessionWaitlistEntry_promotedRegistrationId_key" ON "SessionWaitlistEntry"("promotedRegistrationId");

-- CreateIndex
CREATE INDEX "SessionWaitlistEntry_sessionId_status_createdAt_idx" ON "SessionWaitlistEntry"("sessionId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SessionWaitlistEntry_session_email_waiting_idx"
  ON "SessionWaitlistEntry" ("sessionId", LOWER("attendeeEmail"))
  WHERE status = 'WAITING';

-- AddForeignKey
ALTER TABLE "SessionWaitlistEntry" ADD CONSTRAINT "SessionWaitlistEntry_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionWaitlistEntry" ADD CONSTRAINT "SessionWaitlistEntry_promotedRegistrationId_fkey" FOREIGN KEY ("promotedRegistrationId") REFERENCES "Registration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionWaitlistEntry" ADD CONSTRAINT "SessionWaitlistEntry_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
