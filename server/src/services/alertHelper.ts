import { CapacityAlertState, RegistrationStatus } from '@prisma/client';
import type { AppPrismaClient } from '../lib/prisma.js';

export const ACTIVE_REGISTRATION_STATUSES: RegistrationStatus[] = [
  RegistrationStatus.RESERVED,
  RegistrationStatus.CONFIRMED,
  RegistrationStatus.CHECKED_IN,
];

type PrismaTransactionClient = Parameters<
  Parameters<AppPrismaClient['$transaction']>[0]
>[0];

export async function recalculateSessionAlert(
  tx: PrismaTransactionClient | AppPrismaClient,
  sessionId: string,
  capacity: number
): Promise<number> {
  const occupied = await tx.registration.count({
    where: {
      sessionId,
      status: { in: ACTIVE_REGISTRATION_STATUSES },
    },
  });

  const existing = await tx.sessionCapacityAlert.findUnique({
    where: { sessionId },
  });

  if (occupied >= capacity) {
    if (!existing || existing.state === CapacityAlertState.NONE) {
      await tx.sessionCapacityAlert.upsert({
        where: { sessionId },
        create: {
          sessionId,
          state: CapacityAlertState.ACTIVE,
          triggeredAt: new Date(),
          dismissedAt: null,
          dismissedById: null,
        },
        update: {
          state: CapacityAlertState.ACTIVE,
          triggeredAt: new Date(),
          dismissedAt: null,
          dismissedById: null,
        },
      });
    }
  } else if (existing && existing.state !== CapacityAlertState.NONE) {
    await tx.sessionCapacityAlert.update({
      where: { sessionId },
      data: {
        state: CapacityAlertState.NONE,
      },
    });
  }

  return occupied;
}
