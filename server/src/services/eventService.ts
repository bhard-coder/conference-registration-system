import { UserRole, WaitlistStatus } from '@prisma/client';
import { getEnv } from '../config/env.js';
import {
  assertSessionWithinEventDates,
  assertValidEventDateRange,
  assertValidIanaTimezone,
  formatCalendarDate,
} from '../domain/dateValidation.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import type { SafeUser } from '../types/auth.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { ACTIVE_REGISTRATION_STATUSES } from './alertHelper.js';

export interface CreateEventInput {
  name: string;
  description: string;
  timezone: string;
  startDate: string;
  endDate: string;
  venue: string;
}

export interface UpdateEventInput {
  name?: string;
  description?: string;
  timezone?: string;
  startDate?: string;
  endDate?: string;
  venue?: string;
}

export interface SerializedEvent {
  id: string;
  name: string;
  description: string;
  timezone: string;
  startDate: string;
  endDate: string;
  venue: string;
  isArchived: boolean;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  sessionCount?: number;
}

function serializeEvent(
  event: {
    id: string;
    name: string;
    description: string;
    timezone: string;
    startDate: Date;
    endDate: Date;
    venue: string;
    isArchived: boolean;
    archivedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
    _count?: { sessions: number };
  }
): SerializedEvent {
  return {
    id: event.id,
    name: event.name,
    description: event.description,
    timezone: event.timezone,
    startDate: formatCalendarDate(event.startDate),
    endDate: formatCalendarDate(event.endDate),
    venue: event.venue,
    isArchived: event.isArchived,
    archivedAt: event.archivedAt,
    createdAt: event.createdAt,
    updatedAt: event.updatedAt,
    ...(event._count !== undefined ? { sessionCount: event._count.sessions } : {}),
  };
}

export function createEventService(
  prisma: AppPrismaClient = getPrisma(),
  defaultHoldMinutes: number = getEnv().RESERVATION_HOLD_MINUTES
) {
  async function listEvents(
    viewer: SafeUser,
    options: { includeArchived?: boolean; archivedOnly?: boolean } = {}
  ): Promise<SerializedEvent[]> {
    if (viewer.role === UserRole.ORGANIZER) {
      const where =
        options.archivedOnly === true
          ? { isArchived: true }
          : options.includeArchived === true
            ? {}
            : { isArchived: false };

      const events = await prisma.event.findMany({
        where,
        include: { _count: { select: { sessions: true } } },
        orderBy: [{ startDate: 'asc' }, { createdAt: 'desc' }],
      });
      return events.map(serializeEvent);
    }

    const events = await prisma.event.findMany({
      where: {
        isArchived: false,
        sessions: {
          some: {
            staffAssignments: {
              some: { userId: viewer.id },
            },
          },
        },
      },
      include: {
        _count: {
          select: {
            sessions: {
              where: {
                staffAssignments: {
                  some: { userId: viewer.id },
                },
              },
            },
          },
        },
      },
      orderBy: [{ startDate: 'asc' }, { createdAt: 'desc' }],
    });
    return events.map(serializeEvent);
  }

  async function createEvent(input: CreateEventInput): Promise<SerializedEvent> {
    const timezone = assertValidIanaTimezone(input.timezone);
    const { startDate, endDate } = assertValidEventDateRange(input.startDate, input.endDate);

    const created = await prisma.event.create({
      data: {
        name: input.name.trim(),
        description: input.description.trim(),
        timezone,
        startDate,
        endDate,
        venue: input.venue.trim(),
      },
      include: { _count: { select: { sessions: true } } },
    });

    return serializeEvent(created);
  }

  async function getEventById(eventId: string, viewer: SafeUser) {
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      include: {
        sessions: {
          where:
            viewer.role === UserRole.STAFF
              ? { staffAssignments: { some: { userId: viewer.id } } }
              : undefined,
          orderBy: { startTime: 'asc' },
          include: {
            capacityAlert: {
              select: { state: true, triggeredAt: true, dismissedAt: true },
            },
          },
        },
      },
    });

    if (!event) {
      throw new NotFoundError('Event not found');
    }

    if (viewer.role === UserRole.STAFF) {
      if (event.isArchived || event.sessions.length === 0) {
        throw new ForbiddenError('You do not have access to this event');
      }
    }

    const sessionIds = event.sessions.map((s) => s.id);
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

    return {
      ...serializeEvent(event),
      sessions: event.sessions.map((session) => {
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
      }),
    };
  }

  async function updateEvent(
    eventId: string,
    input: UpdateEventInput
  ): Promise<SerializedEvent> {
    return prisma.$transaction(async (tx) => {
      const existing = await tx.event.findUnique({
        where: { id: eventId },
      });

      if (!existing) {
        throw new NotFoundError('Event not found');
      }

      const nextTimezone =
        input.timezone !== undefined
          ? assertValidIanaTimezone(input.timezone)
          : existing.timezone;
      const nextStartStr =
        input.startDate !== undefined
          ? input.startDate
          : formatCalendarDate(existing.startDate);
      const nextEndStr =
        input.endDate !== undefined
          ? input.endDate
          : formatCalendarDate(existing.endDate);

      const { startDate, endDate } = assertValidEventDateRange(nextStartStr, nextEndStr);

      const datesOrTimezoneChanged =
        nextTimezone !== existing.timezone ||
        formatCalendarDate(startDate) !== formatCalendarDate(existing.startDate) ||
        formatCalendarDate(endDate) !== formatCalendarDate(existing.endDate);

      if (datesOrTimezoneChanged) {
        const sessions = await tx.session.findMany({
          where: { eventId },
          select: { id: true, title: true, startTime: true, durationMinutes: true },
        });

        for (const session of sessions) {
          try {
            assertSessionWithinEventDates(session.startTime, session.durationMinutes, {
              startDate,
              endDate,
              timezone: nextTimezone,
            });
          } catch (err) {
            if (err instanceof BadRequestError) {
              throw new ConflictError(
                `Cannot update event dates/timezone: existing session "${session.title}" would fall outside the new event window`
              );
            }
            throw err;
          }
        }
      }

      const updated = await tx.event.update({
        where: { id: eventId },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.description !== undefined
            ? { description: input.description.trim() }
            : {}),
          timezone: nextTimezone,
          startDate,
          endDate,
          ...(input.venue !== undefined ? { venue: input.venue.trim() } : {}),
        },
        include: { _count: { select: { sessions: true } } },
      });

      return serializeEvent(updated);
    });
  }

  async function archiveEvent(eventId: string): Promise<SerializedEvent> {
    const existing = await prisma.event.findUnique({ where: { id: eventId } });
    if (!existing) {
      throw new NotFoundError('Event not found');
    }

    const updated = await prisma.event.update({
      where: { id: eventId },
      data: {
        isArchived: true,
        archivedAt: existing.archivedAt ?? new Date(),
      },
      include: { _count: { select: { sessions: true } } },
    });

    return serializeEvent(updated);
  }

  async function restoreEvent(eventId: string): Promise<SerializedEvent> {
    const existing = await prisma.event.findUnique({ where: { id: eventId } });
    if (!existing) {
      throw new NotFoundError('Event not found');
    }

    const updated = await prisma.event.update({
      where: { id: eventId },
      data: {
        isArchived: false,
        archivedAt: null,
      },
      include: { _count: { select: { sessions: true } } },
    });

    return serializeEvent(updated);
  }

  return {
    listEvents,
    createEvent,
    getEventById,
    updateEvent,
    archiveEvent,
    restoreEvent,
  };
}
