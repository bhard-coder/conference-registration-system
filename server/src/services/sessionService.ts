import {
  ActorType,
  CapacityAlertState,
  Prisma,
  UserRole,
  WaitlistStatus,
} from '@prisma/client';
import { getEnv } from '../config/env.js';
import {
  assertSessionWithinEventDates,
  formatCalendarDate,
} from '../domain/dateValidation.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { SAFE_USER_SELECT, type SafeUser } from '../types/auth.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { ACTIVE_REGISTRATION_STATUSES, recalculateSessionAlert } from './alertHelper.js';
import { promoteWaitlistInTransaction } from './waitlistHelper.js';

export interface CreateSessionInput {
  title: string;
  startTime: string;
  durationMinutes: number;
  location: string;
  capacity: number;
  reservationHoldMinutes?: number | null;
}

export interface UpdateSessionInput {
  title?: string;
  startTime?: string;
  durationMinutes?: number;
  location?: string;
  capacity?: number;
  reservationHoldMinutes?: number | null;
}

export function createSessionService(
  prisma: AppPrismaClient = getPrisma(),
  defaultHoldMinutes: number = getEnv().RESERVATION_HOLD_MINUTES
) {
  async function listEventSessions(eventId: string, viewer: SafeUser) {
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      select: { id: true, isArchived: true },
    });

    if (!event) {
      throw new NotFoundError('Event not found');
    }

    if (viewer.role === UserRole.STAFF && event.isArchived) {
      throw new ForbiddenError('You do not have access to this archived event');
    }

    const sessions = await prisma.session.findMany({
      where: {
        eventId,
        ...(viewer.role === UserRole.STAFF
          ? { staffAssignments: { some: { userId: viewer.id } } }
          : {}),
      },
      include: {
        capacityAlert: {
          select: { state: true, triggeredAt: true, dismissedAt: true },
        },
      },
      orderBy: { startTime: 'asc' },
    });

    if (viewer.role === UserRole.STAFF && sessions.length === 0) {
      throw new ForbiddenError('You are not assigned to any session in this event');
    }

    const sessionIds = sessions.map((s) => s.id);
    const [counts, waitlistCounts] =
      sessionIds.length > 0
        ? await Promise.all([
            prisma.registration.groupBy({
              by: ['sessionId'],
              where: {
                sessionId: { in: sessionIds },
                status: { in: ACTIVE_REGISTRATION_STATUSES },
              },
              _count: { _all: true },
            }),
            prisma.sessionWaitlistEntry.groupBy({
              by: ['sessionId'],
              where: {
                sessionId: { in: sessionIds },
                status: WaitlistStatus.WAITING,
              },
              _count: { _all: true },
            }),
          ])
        : [[], []];
    const countMap = new Map(counts.map((c) => [c.sessionId, c._count._all]));
    const waitlistMap = new Map(
      waitlistCounts.map((c) => [c.sessionId, c._count._all])
    );

    return sessions.map((session) => {
      const occupiedSeats = countMap.get(session.id) ?? 0;
      return {
        id: session.id,
        eventId: session.eventId,
        title: session.title,
        startTime: session.startTime,
        durationMinutes: session.durationMinutes,
        location: session.location,
        capacity: session.capacity,
        reservationHoldMinutes: session.reservationHoldMinutes,
        effectiveReservationHoldMinutes:
          session.reservationHoldMinutes ?? defaultHoldMinutes,
        occupiedSeats,
        remainingSeats: Math.max(0, session.capacity - occupiedSeats),
        waitlistCount: waitlistMap.get(session.id) ?? 0,
        capacityAlert: session.capacityAlert,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      };
    });
  }

  async function getSessionById(sessionId: string, viewer: SafeUser) {
    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      include: {
        event: true,
        staffAssignments: {
          include: {
            user: { select: SAFE_USER_SELECT },
          },
          orderBy: { assignedAt: 'asc' },
        },
        capacityAlert: {
          select: { state: true, triggeredAt: true, dismissedAt: true },
        },
      },
    });

    if (!session) {
      throw new NotFoundError('Session not found');
    }

    if (viewer.role === UserRole.STAFF) {
      const assigned = session.staffAssignments.some((a) => a.userId === viewer.id);
      if (session.event.isArchived || !assigned) {
        throw new ForbiddenError('You do not have access to this session');
      }
    }

    const [occupiedSeats, waitlistCount] = await Promise.all([
      prisma.registration.count({
        where: {
          sessionId,
          status: { in: ACTIVE_REGISTRATION_STATUSES },
        },
      }),
      prisma.sessionWaitlistEntry.count({
        where: {
          sessionId,
          status: WaitlistStatus.WAITING,
        },
      }),
    ]);

    return {
      id: session.id,
      eventId: session.eventId,
      title: session.title,
      startTime: session.startTime,
      durationMinutes: session.durationMinutes,
      location: session.location,
      capacity: session.capacity,
      reservationHoldMinutes: session.reservationHoldMinutes,
      effectiveReservationHoldMinutes:
        session.reservationHoldMinutes ?? defaultHoldMinutes,
      occupiedSeats,
      remainingSeats: Math.max(0, session.capacity - occupiedSeats),
      waitlistCount,
      capacityAlert: session.capacityAlert,
      event: {
        id: session.event.id,
        name: session.event.name,
        timezone: session.event.timezone,
        startDate: formatCalendarDate(session.event.startDate),
        endDate: formatCalendarDate(session.event.endDate),
        venue: session.event.venue,
        isArchived: session.event.isArchived,
      },
      assignedStaff: session.staffAssignments.map((a) => a.user),
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
    };
  }

  async function createSession(eventId: string, input: CreateSessionInput) {
    return prisma.$transaction(async (tx) => {
      const event = await tx.event.findUnique({
        where: { id: eventId },
      });

      if (!event) {
        throw new NotFoundError('Event not found');
      }

      const startTime = new Date(input.startTime);
      assertSessionWithinEventDates(startTime, input.durationMinutes, event);

      const session = await tx.session.create({
        data: {
          eventId,
          title: input.title.trim(),
          startTime,
          durationMinutes: input.durationMinutes,
          location: input.location.trim(),
          capacity: input.capacity,
          reservationHoldMinutes: input.reservationHoldMinutes ?? null,
        },
      });

      const capacityAlert = await tx.sessionCapacityAlert.create({
        data: {
          sessionId: session.id,
          state: CapacityAlertState.NONE,
        },
        select: { state: true, triggeredAt: true, dismissedAt: true },
      });

      return {
        ...session,
        effectiveReservationHoldMinutes:
          session.reservationHoldMinutes ?? defaultHoldMinutes,
        occupiedSeats: 0,
        remainingSeats: session.capacity,
        waitlistCount: 0,
        capacityAlert,
      };
    });
  }

  async function updateSession(sessionId: string, input: UpdateSessionInput) {
    return prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          eventId: string;
          startTime: Date;
          durationMinutes: number;
          capacity: number;
        }>
      >`
        SELECT id, "eventId", "startTime", "durationMinutes", capacity
        FROM "Session"
        WHERE id = ${sessionId}::uuid
        FOR UPDATE
      `;

      const current = locked[0];
      if (!current) {
        throw new NotFoundError('Session not found');
      }

      const event = await tx.event.findUniqueOrThrow({
        where: { id: current.eventId },
      });

      const nextStartTime =
        input.startTime !== undefined ? new Date(input.startTime) : current.startTime;
      const nextDuration =
        input.durationMinutes !== undefined
          ? input.durationMinutes
          : current.durationMinutes;
      const nextCapacity =
        input.capacity !== undefined ? input.capacity : current.capacity;

      assertSessionWithinEventDates(nextStartTime, nextDuration, event);

      const occupiedSeats = await tx.registration.count({
        where: {
          sessionId,
          status: { in: ACTIVE_REGISTRATION_STATUSES },
        },
      });

      if (nextCapacity < occupiedSeats) {
        throw new ConflictError(
          `Cannot reduce session capacity to ${nextCapacity}; ${occupiedSeats} seats are currently occupied`
        );
      }

      const updated = await tx.session.update({
        where: { id: sessionId },
        data: {
          ...(input.title !== undefined ? { title: input.title.trim() } : {}),
          startTime: nextStartTime,
          durationMinutes: nextDuration,
          ...(input.location !== undefined ? { location: input.location.trim() } : {}),
          capacity: nextCapacity,
          ...(input.reservationHoldMinutes !== undefined
            ? { reservationHoldMinutes: input.reservationHoldMinutes }
            : {}),
        },
      });

      if (nextCapacity > occupiedSeats) {
        await promoteWaitlistInTransaction(tx, {
          sessionId,
          capacity: nextCapacity,
          reservationHoldMinutes: updated.reservationHoldMinutes,
          defaultHoldMinutes,
          actorId: null,
          actorType: ActorType.SYSTEM,
        });
      }

      const finalOccupiedSeats = await tx.registration.count({
        where: {
          sessionId,
          status: { in: ACTIVE_REGISTRATION_STATUSES },
        },
      });

      const waitlistCount = await tx.sessionWaitlistEntry.count({
        where: {
          sessionId,
          status: WaitlistStatus.WAITING,
        },
      });

      await recalculateSessionAlert(tx, sessionId, nextCapacity);

      const capacityAlert = await tx.sessionCapacityAlert.findUnique({
        where: { sessionId },
        select: { state: true, triggeredAt: true, dismissedAt: true },
      });

      return {
        ...updated,
        effectiveReservationHoldMinutes:
          updated.reservationHoldMinutes ?? defaultHoldMinutes,
        occupiedSeats: finalOccupiedSeats,
        remainingSeats: Math.max(0, nextCapacity - finalOccupiedSeats),
        waitlistCount,
        capacityAlert,
      };
    });
  }

  async function deleteSession(sessionId: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "Session" WHERE id = ${sessionId}::uuid FOR UPDATE
      `;

      if (!locked[0]) {
        throw new NotFoundError('Session not found');
      }

      const totalRegistrations = await tx.registration.count({
        where: { sessionId },
      });

      if (totalRegistrations > 0) {
        throw new ConflictError(
          'Cannot delete a session that has existing registrations; archive the parent event instead'
        );
      }

      await tx.sessionWaitlistEntry.deleteMany({ where: { sessionId } });
      await tx.sessionStaffAssignment.deleteMany({ where: { sessionId } });
      await tx.sessionCapacityAlert.deleteMany({ where: { sessionId } });
      await tx.session.delete({ where: { id: sessionId } });
    });
  }

  async function listSessions(
    viewer: SafeUser,
    options: { eventId?: string; includeArchived?: boolean } = {}
  ) {
    const isStaff = viewer.role === UserRole.STAFF;
    const includeArchived = !isStaff && options.includeArchived === true;

    const sessions = await prisma.session.findMany({
      where: {
        ...(options.eventId ? { eventId: options.eventId } : {}),
        event: includeArchived ? undefined : { isArchived: false },
        ...(isStaff
          ? { staffAssignments: { some: { userId: viewer.id } } }
          : {}),
      },
      include: {
        event: {
          select: {
            id: true,
            name: true,
            timezone: true,
            startDate: true,
            endDate: true,
            venue: true,
            isArchived: true,
          },
        },
        capacityAlert: {
          select: { state: true, triggeredAt: true, dismissedAt: true },
        },
      },
      orderBy: { startTime: 'asc' },
    });

    const sessionIds = sessions.map((s) => s.id);
    const [counts, waitlistCounts] =
      sessionIds.length > 0
        ? await Promise.all([
            prisma.registration.groupBy({
              by: ['sessionId'],
              where: {
                sessionId: { in: sessionIds },
                status: { in: ACTIVE_REGISTRATION_STATUSES },
              },
              _count: { _all: true },
            }),
            prisma.sessionWaitlistEntry.groupBy({
              by: ['sessionId'],
              where: {
                sessionId: { in: sessionIds },
                status: WaitlistStatus.WAITING,
              },
              _count: { _all: true },
            }),
          ])
        : [[], []];
    const countMap = new Map(counts.map((c) => [c.sessionId, c._count._all]));
    const waitlistMap = new Map(
      waitlistCounts.map((c) => [c.sessionId, c._count._all])
    );

    return sessions.map((session) => {
      const occupiedSeats = countMap.get(session.id) ?? 0;
      return {
        id: session.id,
        eventId: session.eventId,
        title: session.title,
        startTime: session.startTime,
        durationMinutes: session.durationMinutes,
        location: session.location,
        capacity: session.capacity,
        reservationHoldMinutes: session.reservationHoldMinutes,
        effectiveReservationHoldMinutes:
          session.reservationHoldMinutes ?? defaultHoldMinutes,
        occupiedSeats,
        remainingSeats: Math.max(0, session.capacity - occupiedSeats),
        waitlistCount: waitlistMap.get(session.id) ?? 0,
        capacityAlert: session.capacityAlert,
        event: {
          ...session.event,
          startDate: formatCalendarDate(session.event.startDate),
          endDate: formatCalendarDate(session.event.endDate),
        },
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
      };
    });
  }

  async function listSessionStaff(sessionId: string, viewer: SafeUser) {
    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      include: {
        event: { select: { isArchived: true } },
        staffAssignments: {
          include: {
            user: { select: SAFE_USER_SELECT },
          },
          orderBy: { assignedAt: 'asc' },
        },
      },
    });

    if (!session) {
      throw new NotFoundError('Session not found');
    }

    if (viewer.role === UserRole.STAFF) {
      const assigned = session.staffAssignments.some((a) => a.userId === viewer.id);
      if (session.event.isArchived || !assigned) {
        throw new ForbiddenError('You do not have access to this session');
      }
    }

    return session.staffAssignments.map((a) => a.user);
  }

  async function assignStaff(
    sessionId: string,
    userId: string,
    assignedById: string
  ) {
    const [session, targetUser] = await Promise.all([
      prisma.session.findUnique({ where: { id: sessionId }, select: { id: true } }),
      prisma.user.findUnique({ where: { id: userId }, select: SAFE_USER_SELECT }),
    ]);

    if (!session) {
      throw new NotFoundError('Session not found');
    }
    if (!targetUser) {
      throw new NotFoundError('User not found');
    }
    if (!targetUser.isActive) {
      throw new BadRequestError('Cannot assign an inactive user to a session');
    }
    if (targetUser.role !== UserRole.STAFF) {
      throw new BadRequestError('Only STAFF users can be assigned to sessions');
    }

    try {
      const assignment = await prisma.sessionStaffAssignment.create({
        data: {
          sessionId,
          userId,
          assignedById,
        },
        include: {
          user: { select: SAFE_USER_SELECT },
        },
      });
      return assignment;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictError('Staff member is already assigned to this session');
      }
      throw error;
    }
  }

  async function unassignStaff(sessionId: string, userId: string): Promise<void> {
    const existing = await prisma.sessionStaffAssignment.findUnique({
      where: { sessionId_userId: { sessionId, userId } },
      select: { id: true },
    });

    if (!existing) {
      throw new NotFoundError('Staff assignment not found');
    }

    await prisma.sessionStaffAssignment.delete({
      where: { id: existing.id },
    });
  }

  return {
    listSessions,
    listEventSessions,
    getSessionById,
    listSessionStaff,
    createSession,
    updateSession,
    deleteSession,
    assignStaff,
    unassignStaff,
  };
}
