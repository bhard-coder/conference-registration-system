import {
  ActorType,
  HistoryEntryType,
  RegistrationStatus,
} from '@prisma/client';
import { getEnv } from '../config/env.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { recalculateSessionAlert } from './alertHelper.js';
import { promoteWaitlistInTransaction } from './waitlistHelper.js';

export interface ExpirySweepResult {
  expiredCount: number;
  affectedSessionIds: string[];
}

export async function expireStaleReservations(
  prisma: AppPrismaClient = getPrisma(),
  now: Date = new Date(),
  defaultHoldMinutes: number = getEnv().RESERVATION_HOLD_MINUTES
): Promise<ExpirySweepResult> {
  let expiredCount = 0;
  const affectedSet = new Set<string>();

  while (true) {
    // Non-locking discovery of sessions with expired RESERVED rows
    const candidateSessions = await prisma.$queryRaw<Array<{ sessionId: string }>>`
      SELECT DISTINCT "sessionId"
      FROM "Registration"
      WHERE status = 'RESERVED' AND "expiresAt" <= ${now}
      ORDER BY "sessionId" ASC
      LIMIT 50
    `;

    if (candidateSessions.length === 0) {
      break;
    }

    let expiredInPass = 0;

    for (const { sessionId } of candidateSessions) {
      const countForSession = await prisma.$transaction(async (tx) => {
        // Strict global lock order: Session -> Registration -> SessionCapacityAlert
        const lockedSession = await tx.$queryRaw<
          Array<{
            id: string;
            capacity: number;
            reservationHoldMinutes: number | null;
          }>
        >`
          SELECT id, capacity, "reservationHoldMinutes"
          FROM "Session"
          WHERE id = ${sessionId}::uuid
          FOR UPDATE
        `;

        const session = lockedSession[0];
        if (!session) {
          return 0;
        }

        const expiredRows = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id
          FROM "Registration"
          WHERE "sessionId" = ${sessionId}::uuid
            AND status = 'RESERVED'
            AND "expiresAt" <= ${now}
          ORDER BY id ASC
          FOR UPDATE
        `;

        if (expiredRows.length === 0) {
          return 0;
        }

        const ids = expiredRows.map((r) => r.id);

        await tx.registration.updateMany({
          where: { id: { in: ids } },
          data: {
            status: RegistrationStatus.EXPIRED,
            expiredAt: now,
          },
        });

        await tx.registrationHistory.createMany({
          data: ids.map((registrationId) => ({
            registrationId,
            entryType: HistoryEntryType.STATUS_CHANGE,
            fromStatus: RegistrationStatus.RESERVED,
            toStatus: RegistrationStatus.EXPIRED,
            note: 'Reservation expired automatically after holding window elapsed',
            actorId: null,
            actorType: ActorType.SYSTEM,
          })),
        });

        await promoteWaitlistInTransaction(tx, {
          sessionId,
          capacity: session.capacity,
          reservationHoldMinutes: session.reservationHoldMinutes,
          defaultHoldMinutes,
          actorId: null,
          actorType: ActorType.SYSTEM,
          now,
        });

        await recalculateSessionAlert(tx, sessionId, session.capacity);

        return ids.length;
      });

      if (countForSession > 0) {
        expiredInPass += countForSession;
        expiredCount += countForSession;
        affectedSet.add(sessionId);
      }
    }

    if (expiredInPass === 0) {
      break;
    }
  }

  return {
    expiredCount,
    affectedSessionIds: Array.from(affectedSet),
  };
}
