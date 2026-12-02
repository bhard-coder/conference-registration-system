import { CapacityAlertState, UserRole } from '@prisma/client';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import type { SafeUser } from '../types/auth.js';
import { ConflictError, NotFoundError } from '../utils/errors.js';
import { ACTIVE_REGISTRATION_STATUSES } from './alertHelper.js';

export function createAlertService(prisma: AppPrismaClient = getPrisma()) {
  async function listActiveAlerts(viewer: SafeUser) {
    const isStaff = viewer.role === UserRole.STAFF;

    const alerts = await prisma.sessionCapacityAlert.findMany({
      where: {
        state: CapacityAlertState.ACTIVE,
        session: {
          event: { isArchived: false },
          ...(isStaff
            ? { staffAssignments: { some: { userId: viewer.id } } }
            : {}),
        },
      },
      include: {
        session: {
          select: {
            id: true,
            title: true,
            startTime: true,
            location: true,
            capacity: true,
            event: {
              select: {
                id: true,
                name: true,
                timezone: true,
              },
            },
          },
        },
      },
      orderBy: [{ triggeredAt: 'desc' }, { updatedAt: 'desc' }],
    });

    const sessionIds = alerts.map((a) => a.sessionId);
    const counts =
      sessionIds.length > 0
        ? await prisma.registration.groupBy({
            by: ['sessionId'],
            where: {
              sessionId: { in: sessionIds },
              status: { in: ACTIVE_REGISTRATION_STATUSES },
            },
            _count: { _all: true },
          })
        : [];
    const countMap = new Map(counts.map((c) => [c.sessionId, c._count._all]));

    const items = alerts.map((a) => ({
      sessionId: a.sessionId,
      state: a.state,
      triggeredAt: a.triggeredAt,
      occupiedSeats: countMap.get(a.sessionId) ?? 0,
      session: a.session,
    }));

    return {
      activeCount: items.length,
      alerts: items,
    };
  }

  async function dismissAlert(sessionId: string, actorUserId: string) {
    return prisma.$transaction(async (tx) => {
      const lockedSession = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Session" WHERE id = ${sessionId}::uuid FOR UPDATE
      `;
      if (!lockedSession[0]) {
        throw new NotFoundError('Session not found');
      }

      const alert = await tx.sessionCapacityAlert.findUnique({
        where: { sessionId },
      });

      if (!alert || alert.state !== CapacityAlertState.ACTIVE) {
        throw new ConflictError(
          'No active capacity alert exists for this session to dismiss'
        );
      }

      return tx.sessionCapacityAlert.update({
        where: { sessionId },
        data: {
          state: CapacityAlertState.DISMISSED,
          dismissedAt: new Date(),
          dismissedById: actorUserId,
        },
      });
    });
  }

  return {
    listActiveAlerts,
    dismissAlert,
  };
}
