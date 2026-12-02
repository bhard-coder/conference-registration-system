-- AlterTable
ALTER TABLE "Session" ADD COLUMN "reservationHoldMinutes" INTEGER;

-- AddConstraint
ALTER TABLE "Session"
  ADD CONSTRAINT "Session_reservationHoldMinutes_check"
  CHECK ("reservationHoldMinutes" IS NULL OR "reservationHoldMinutes" >= 1);
