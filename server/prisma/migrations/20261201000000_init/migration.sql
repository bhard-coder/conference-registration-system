-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ORGANIZER', 'STAFF');

-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('RESERVED', 'CONFIRMED', 'CHECKED_IN', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "HistoryEntryType" AS ENUM ('CREATED', 'STATUS_CHANGE', 'NOTE');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('USER', 'SYSTEM');

-- CreateEnum
CREATE TYPE "CapacityAlertState" AS ENUM ('NONE', 'ACTIVE', 'DISMISSED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Event" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "venue" TEXT NOT NULL,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "archivedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Event_date_range_check" CHECK ("endDate" >= "startDate")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "startTime" TIMESTAMPTZ(6) NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "location" TEXT NOT NULL,
    "capacity" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Session_positive_limits_check" CHECK ("durationMinutes" > 0 AND "capacity" > 0)
);

-- CreateTable
CREATE TABLE "SessionStaffAssignment" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "assignedById" UUID NOT NULL,
    "assignedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionStaffAssignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Registration" (
    "id" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "attendeeName" TEXT NOT NULL,
    "attendeeEmail" TEXT NOT NULL,
    "status" "RegistrationStatus" NOT NULL DEFAULT 'RESERVED',
    "reservedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "confirmedAt" TIMESTAMPTZ(6),
    "checkedInAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "expiredAt" TIMESTAMPTZ(6),
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Registration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationHistory" (
    "id" UUID NOT NULL,
    "registrationId" UUID NOT NULL,
    "entryType" "HistoryEntryType" NOT NULL,
    "fromStatus" "RegistrationStatus",
    "toStatus" "RegistrationStatus",
    "note" TEXT,
    "actorId" UUID,
    "actorType" "ActorType" NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegistrationHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionCapacityAlert" (
    "sessionId" UUID NOT NULL,
    "state" "CapacityAlertState" NOT NULL DEFAULT 'NONE',
    "triggeredAt" TIMESTAMPTZ(6),
    "dismissedAt" TIMESTAMPTZ(6),
    "dismissedById" UUID,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "SessionCapacityAlert_pkey" PRIMARY KEY ("sessionId")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex (case-insensitive normalized user email uniqueness)
CREATE UNIQUE INDEX "User_email_lower_idx" ON "User"(LOWER("email"));

-- CreateIndex
CREATE INDEX "Event_isArchived_idx" ON "Event"("isArchived");

-- CreateIndex
CREATE INDEX "Session_eventId_idx" ON "Session"("eventId");

-- CreateIndex
CREATE INDEX "Session_startTime_idx" ON "Session"("startTime");

-- CreateIndex
CREATE INDEX "SessionStaffAssignment_userId_idx" ON "SessionStaffAssignment"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "SessionStaffAssignment_sessionId_userId_key" ON "SessionStaffAssignment"("sessionId", "userId");

-- CreateIndex
CREATE INDEX "Registration_sessionId_status_idx" ON "Registration"("sessionId", "status");

-- CreateIndex
CREATE INDEX "Registration_status_expiresAt_idx" ON "Registration"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "Registration_reservedAt_idx" ON "Registration"("reservedAt");

-- CreateIndex
CREATE INDEX "Registration_checkedInAt_idx" ON "Registration"("checkedInAt");

-- CreateIndex
CREATE INDEX "Registration_expiredAt_idx" ON "Registration"("expiredAt");

-- CreateIndex (active-registration partial unique index)
CREATE UNIQUE INDEX "Registration_session_email_active_idx"
ON "Registration"("sessionId", LOWER("attendeeEmail"))
WHERE "status" IN ('RESERVED', 'CONFIRMED', 'CHECKED_IN');

-- CreateIndex
CREATE INDEX "RegistrationHistory_registrationId_createdAt_idx" ON "RegistrationHistory"("registrationId", "createdAt");

-- CreateIndex
CREATE INDEX "SessionCapacityAlert_state_idx" ON "SessionCapacityAlert"("state");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionStaffAssignment" ADD CONSTRAINT "SessionStaffAssignment_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionStaffAssignment" ADD CONSTRAINT "SessionStaffAssignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionStaffAssignment" ADD CONSTRAINT "SessionStaffAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationHistory" ADD CONSTRAINT "RegistrationHistory_registrationId_fkey" FOREIGN KEY ("registrationId") REFERENCES "Registration"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationHistory" ADD CONSTRAINT "RegistrationHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionCapacityAlert" ADD CONSTRAINT "SessionCapacityAlert_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionCapacityAlert" ADD CONSTRAINT "SessionCapacityAlert_dismissedById_fkey" FOREIGN KEY ("dismissedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Append-only immutability trigger on RegistrationHistory
CREATE OR REPLACE FUNCTION prevent_registration_history_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'RegistrationHistory records are immutable and cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER registration_history_immutable
BEFORE UPDATE OR DELETE ON "RegistrationHistory"
FOR EACH ROW
EXECUTE FUNCTION prevent_registration_history_mutation();
