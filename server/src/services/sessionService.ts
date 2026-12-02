import { CapacityAlertState, UserRole } from '@prisma/client';
import {
  assertSessionWithinEventDates,
  formatCalendarDate,
} from '../domain/dateValidation.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { SAFE_USER_SELECT, type SafeUser } from '../types/auth.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { ACTIVE_REGISTRATION_STATUSES, recalculateSessionAlert } from './alertHelper.js';

export interface CreateSessionInput {
  title: string;
  startTime: string;
  durationMinutes: number;
  location: string;
  capacity: number;
}

export interface UpdateSessionInput {
  title?: string;
  startTime?: string;
  durationMinutes?: number;
  location?: string;
  capacity?: number;
}

export function createSessionService(prisma: AppPrismaClient = getPrisma()) {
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
        occupiedSeats,
        remainingSeats: Math.max(0, session.capacity - occupiedSeats),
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

    const occupiedSeats = await prisma.registration.count({
      where: {
        sessionId,
        status: { in: ACTIVE_REGISTRATION_STATUSES },
      },
    });

    return {
      id: session.id,
      eventId: session.eventId,
      title: session.title,
      startTime: session.startTime,
      durationMinutes: session.durationMinutes,
      location: session.location,
      capacity: session.capacity,
      occupiedSeats,
      remainingSeats: Math.max(0, session.capacity - occupiedSeats),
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
        occupiedSeats: 0,
        remainingSeats: session.capacity,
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
        },
      });

      await recalculateSessionAlert(tx, sessionId, nextCapacity);

      const capacityAlert = await tx.sessionCapacityAlert.findUnique({
        where: { sessionId },
        select: { state: true, triggeredAt: true, dismissedAt: true },
      });

      return {
        ...updated,
        occupiedSeats,
        remainingSeats: Math.max(0, nextCapacity - occupiedSeats),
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

      await tx.sessionStaffAssignment.deleteMany({ where: { sessionId } });
      await tx.sessionCapacityAlert.deleteMany({ where: { sessionId } });
      await tx.session.delete({ where: { id: sessionId } });
    });
  }

  return {
    listEventSessions,
    getSessionById,
    createSession,
    updateSession,
    deleteSession,
  };
}
