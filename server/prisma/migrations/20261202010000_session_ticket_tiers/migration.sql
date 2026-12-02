-- CreateEnum
CREATE TYPE "TicketTier" AS ENUM ('SESSION_ONLY', 'SESSION_WITH_QA', 'SESSION_QA_AND_FOOD');

-- AlterTable
ALTER TABLE "Registration"
  ADD COLUMN "ticketTier" "TicketTier" NOT NULL DEFAULT 'SESSION_ONLY',
  ADD COLUMN "ticketPriceInr" INTEGER NOT NULL DEFAULT 100;

-- AddConstraint
ALTER TABLE "Registration"
  ADD CONSTRAINT "Registration_ticketPriceInr_check"
  CHECK ("ticketPriceInr" IN (100, 200, 300));
