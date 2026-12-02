import {
  ActorType,
  HistoryEntryType,
  Prisma,
  RegistrationStatus,
  TicketTier,
  UserRole,
  WaitlistStatus,
} from '@prisma/client';
import { getEnv } from '../config/env.js';
import { getTicketPriceInr } from '../domain/tickets.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import type { SafeUser } from '../types/auth.js';
import { normalizeEmail } from '../utils/email.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { ACTIVE_REGISTRATION_STATUSES, recalculateSessionAlert } from './alertHelper.js';

export interface AddWaitlistInput {
  attendeeName: string;
  attendeeEmail: string;
  ticketTier?: TicketTier;
  note?: string;
}

export function createWaitlistService(
  prisma: AppPrismaClient = getPrisma(),
  defaultHoldMinutes: number = getEnv().RESERVATION_HOLD_MINUTES
) {
  async function listSessionWaitlist(sessionId: string, viewer: SafeUser) {
    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      include: {
        event: { select: { isArchived: true } },
        staffAssignments:
          viewer.role === UserRole.STAFF
            ? { where: { userId: viewer.id }, select: { id: true } }
            : false,
      },
    });

    if (!session) {
      throw new NotFoundError('Session not found');
    }

    if (viewer.role === UserRole.STAFF) {
      const assigned =
        Array.isArray(session.staffAssignments) && session.staffAssignments.length > 0;
      if (session.event.isArchived || !assigned) {
        throw new ForbiddenError('You do not have access to this session');
      }
    }

    return prisma.sessionWaitlistEntry.findMany({
      where: {
        sessionId,
        status: WaitlistStatus.WAITING,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async function addToWaitlist(
    sessionId: string,
    input: AddWaitlistInput,
    viewer: SafeUser
  ) {
    const attendeeEmail = normalizeEmail(input.attendeeEmail);
    const attendeeName = input.attendeeName.trim();
    const note = input.note?.trim() || null;
    const ticketTier = input.ticketTier ?? TicketTier.SESSION_ONLY;
    const ticketPriceInr = getTicketPriceInr(ticketTier);

    return prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<
        Array<{ id: string; capacity: number; isArchived: boolean }>
      >`
        SELECT s.id, s.capacity, e."isArchived"
        FROM "Session" s
        JOIN "Event" e ON e.id = s."eventId"
        WHERE s.id = ${sessionId}::uuid
        FOR UPDATE OF s
      `;

      const session = lockedSessions[0];
      if (!session) {
        throw new NotFoundError('Session not found');
      }

      if (viewer.role === UserRole.STAFF) {
        if (session.isArchived) {
          throw new ForbiddenError('You do not have access to this archived event');
        }
        const assignment = await tx.sessionStaffAssignment.findUnique({
          where: { sessionId_userId: { sessionId, userId: viewer.id } },
          select: { id: true },
        });
        if (!assignment) {
          throw new ForbiddenError('You are not assigned to this session');
        }
      }

      if (session.isArchived) {
        throw new ConflictError('Cannot join waitlist for an archived event');
      }

      const occupied = await tx.registration.count({
        where: {
          sessionId,
          status: { in: ACTIVE_REGISTRATION_STATUSES },
        },
      });

      if (occupied < session.capacity) {
        throw new ConflictError(
          'Session still has available seats; register the attendee directly'
        );
      }

      const duplicateRegistration = await tx.registration.findFirst({
        where: {
          sessionId,
          attendeeEmail,
          status: { in: ACTIVE_REGISTRATION_STATUSES },
        },
        select: { id: true },
      });

      if (duplicateRegistration) {
        throw new ConflictError(
          'An active registration with this email already exists for this session'
        );
      }

      const duplicateWaitlist = await tx.sessionWaitlistEntry.findFirst({
        where: {
          sessionId,
          attendeeEmail,
          status: WaitlistStatus.WAITING,
        },
        select: { id: true },
      });

      if (duplicateWaitlist) {
        throw new ConflictError(
          'Attendee with this email is already on the waiting list for this session'
        );
      }

      try {
        return await tx.sessionWaitlistEntry.create({
          data: {
            sessionId,
            attendeeName,
            attendeeEmail,
            ticketTier,
            ticketPriceInr,
            note,
            status: WaitlistStatus.WAITING,
            createdById: viewer.id,
          },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictError(
            'Attendee with this email is already on the waiting list for this session'
          );
        }
        throw error;
      }
    });
  }

  async function promoteWaitlistEntry(entryId: string, viewer: SafeUser) {
    const lookup = await prisma.sessionWaitlistEntry.findUnique({
      where: { id: entryId },
      select: { id: true, sessionId: true },
    });

    if (!lookup) {
      throw new NotFoundError('Waitlist entry not found');
    }

    return prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<
        Array<{
          id: string;
          capacity: number;
          reservationHoldMinutes: number | null;
          isArchived: boolean;
        }>
      >`
        SELECT s.id, s.capacity, s."reservationHoldMinutes", e."isArchived"
        FROM "Session" s
        JOIN "Event" e ON e.id = s."eventId"
        WHERE s.id = ${lookup.sessionId}::uuid
        FOR UPDATE OF s
      `;

      const session = lockedSessions[0];
      if (!session) {
        throw new NotFoundError('Session not found');
      }

      if (viewer.role === UserRole.STAFF) {
        if (session.isArchived) {
          throw new ForbiddenError('You do not have access to this archived event');
        }
        const assignment = await tx.sessionStaffAssignment.findUnique({
          where: {
            sessionId_userId: { sessionId: session.id, userId: viewer.id },
          },
          select: { id: true },
        });
        if (!assignment) {
          throw new ForbiddenError('You are not assigned to this session');
        }
      }

      if (session.isArchived) {
        throw new ConflictError('Cannot promote waitlist entries for an archived event');
      }

      const entry = await tx.sessionWaitlistEntry.findUnique({
        where: { id: entryId },
      });

      if (!entry) {
        throw new NotFoundError('Waitlist entry not found');
      }

      if (entry.status !== WaitlistStatus.WAITING) {
        throw new ConflictError(`Waitlist entry is already ${entry.status}`);
      }

      const occupied = await tx.registration.count({
        where: {
          sessionId: session.id,
          status: { in: ACTIVE_REGISTRATION_STATUSES },
        },
      });

      if (occupied >= session.capacity) {
        throw new ConflictError('Session is at full capacity');
      }

      const duplicate = await tx.registration.findFirst({
        where: {
          sessionId: session.id,
          attendeeEmail: entry.attendeeEmail,
          status: { in: ACTIVE_REGISTRATION_STATUSES },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw new ConflictError(
          'An active registration with this email already exists for this session'
        );
      }

      const now = new Date();
      const effectiveHoldMinutes =
        session.reservationHoldMinutes ?? defaultHoldMinutes;
      const expiresAt = new Date(now.getTime() + effectiveHoldMinutes * 60_000);

      const registration = await tx.registration.create({
        data: {
          sessionId: session.id,
          attendeeName: entry.attendeeName,
          attendeeEmail: entry.attendeeEmail,
          ticketTier: entry.ticketTier,
          ticketPriceInr: entry.ticketPriceInr,
          status: RegistrationStatus.RESERVED,
          reservedAt: now,
          expiresAt,
          createdById: viewer.id,
        },
      });

      await tx.registrationHistory.create({
        data: {
          registrationId: registration.id,
          entryType: HistoryEntryType.CREATED,
          fromStatus: null,
          toStatus: RegistrationStatus.RESERVED,
          note: 'Promoted from waiting list',
          actorId: viewer.id,
          actorType: ActorType.USER,
        },
      });

      const updatedEntry = await tx.sessionWaitlistEntry.update({
        where: { id: entry.id },
        data: {
          status: WaitlistStatus.PROMOTED,
          promotedRegistrationId: registration.id,
          promotedAt: now,
        },
      });

      await recalculateSessionAlert(tx, session.id, session.capacity);

      return { entry: updatedEntry, registration };
    });
  }

  async function removeWaitlistEntry(entryId: string, viewer: SafeUser) {
    const existing = await prisma.sessionWaitlistEntry.findUnique({
      where: { id: entryId },
      include: {
        session: {
          select: {
            id: true,
            event: { select: { isArchived: true } },
            staffAssignments:
              viewer.role === UserRole.STAFF
                ? { where: { userId: viewer.id }, select: { id: true } }
                : false,
          },
        },
      },
    });

    if (!existing) {
      throw new NotFoundError('Waitlist entry not found');
    }

    if (viewer.role === UserRole.STAFF) {
      const assigned =
        Array.isArray(existing.session.staffAssignments) &&
        existing.session.staffAssignments.length > 0;
      if (existing.session.event.isArchived || !assigned) {
        throw new ForbiddenError('You do not have access to this session');
      }
    }

    if (existing.session.event.isArchived) {
      throw new ConflictError('Cannot modify waitlist for an archived event');
    }

    if (existing.status !== WaitlistStatus.WAITING) {
      throw new ConflictError(`Waitlist entry is already ${existing.status}`);
    }

    const updated = await prisma.sessionWaitlistEntry.update({
      where: { id: entryId },
      data: { status: WaitlistStatus.REMOVED },
    });

    return { entry: updated };
  }

  return {
    listSessionWaitlist,
    addToWaitlist,
    promoteWaitlistEntry,
    removeWaitlistEntry,
  };
}
