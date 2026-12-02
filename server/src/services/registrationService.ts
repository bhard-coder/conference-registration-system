import {
  ActorType,
  HistoryEntryType,
  Prisma,
  RegistrationStatus,
  TicketTier,
  UserRole,
} from '@prisma/client';
import { getEnv } from '../config/env.js';
import { assertValidTransition } from '../domain/registrationStateMachine.js';
import { getTicketPriceInr } from '../domain/tickets.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { SAFE_USER_SELECT, type SafeUser } from '../types/auth.js';
import { normalizeEmail } from '../utils/email.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { ACTIVE_REGISTRATION_STATUSES, recalculateSessionAlert } from './alertHelper.js';
import { promoteWaitlistInTransaction } from './waitlistHelper.js';

export interface CreateRegistrationInput {
  attendeeName: string;
  attendeeEmail: string;
  ticketTier?: TicketTier;
  note?: string;
}

export interface ListRegistrationsQuery {
  search?: string;
  email?: string;
  eventId?: string;
  sessionId?: string;
  status?: RegistrationStatus[];
  includeArchived?: boolean;
  sortBy?: 'reservedAt' | 'status' | 'session';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export function createRegistrationService(
  prisma: AppPrismaClient = getPrisma(),
  holdMinutes: number = getEnv().RESERVATION_HOLD_MINUTES
) {
  async function createRegistration(
    sessionId: string,
    input: CreateRegistrationInput,
    viewer: SafeUser
  ) {
    const attendeeEmail = normalizeEmail(input.attendeeEmail);
    const attendeeName = input.attendeeName.trim();
    const note = input.note?.trim() || null;

    return prisma.$transaction(async (tx) => {
      const lockedSessions = await tx.$queryRaw<
        Array<{
          id: string;
          capacity: number;
          reservationHoldMinutes: number | null;
          eventId: string;
          isArchived: boolean;
        }>
      >`
        SELECT s.id, s.capacity, s."reservationHoldMinutes", s."eventId", e."isArchived"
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
        throw new ConflictError('Cannot create registrations for an archived event');
      }

      const duplicate = await tx.registration.findFirst({
        where: {
          sessionId,
          attendeeEmail,
          status: { in: ACTIVE_REGISTRATION_STATUSES },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw new ConflictError(
          'An active registration with this email already exists for this session'
        );
      }

      const occupied = await tx.registration.count({
        where: {
          sessionId,
          status: { in: ACTIVE_REGISTRATION_STATUSES },
        },
      });

      if (occupied >= session.capacity) {
        throw new ConflictError('Session is at full capacity');
      }

      const now = new Date();
      const effectiveHoldMinutes = session.reservationHoldMinutes ?? holdMinutes;
      const expiresAt = new Date(now.getTime() + effectiveHoldMinutes * 60_000);
      const ticketTier = input.ticketTier ?? TicketTier.SESSION_ONLY;
      const ticketPriceInr = getTicketPriceInr(ticketTier);

      let registration;
      try {
        registration = await tx.registration.create({
          data: {
            sessionId,
            attendeeName,
            attendeeEmail,
            ticketTier,
            ticketPriceInr,
            status: RegistrationStatus.RESERVED,
            reservedAt: now,
            expiresAt,
            createdById: viewer.id,
          },
        });
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictError(
            'An active registration with this email already exists for this session'
          );
        }
        throw error;
      }

      await tx.registrationHistory.create({
        data: {
          registrationId: registration.id,
          entryType: HistoryEntryType.CREATED,
          fromStatus: null,
          toStatus: RegistrationStatus.RESERVED,
          note,
          actorId: viewer.id,
          actorType: ActorType.USER,
        },
      });

      await recalculateSessionAlert(tx, sessionId, session.capacity);

      return registration;
    });
  }

  async function transitionRegistration(
    registrationId: string,
    targetStatus: 'CONFIRMED' | 'CHECKED_IN' | 'CANCELLED',
    viewer: SafeUser,
    note?: string
  ) {
    const lookup = await prisma.registration.findUnique({
      where: { id: registrationId },
      select: { id: true, sessionId: true },
    });

    if (!lookup) {
      throw new NotFoundError('Registration not found');
    }

    const cleanNote = note?.trim() || null;

    return prisma.$transaction(async (tx) => {
      // Lock Session first (strict global lock order: Session -> Registration -> SessionCapacityAlert)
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
        throw new ConflictError(
          'Cannot modify registrations belonging to an archived event'
        );
      }

      const lockedRegs = await tx.$queryRaw<
        Array<{
          id: string;
          sessionId: string;
          status: RegistrationStatus;
          expiresAt: Date;
        }>
      >`
        SELECT id, "sessionId", status, "expiresAt"
        FROM "Registration"
        WHERE id = ${registrationId}::uuid
        FOR UPDATE
      `;

      const current = lockedRegs[0];
      if (!current) {
        throw new NotFoundError('Registration not found');
      }

      assertValidTransition(current.status, targetStatus, ActorType.USER);

      const now = new Date();
      if (
        current.status === RegistrationStatus.RESERVED &&
        targetStatus === RegistrationStatus.CONFIRMED &&
        current.expiresAt <= now
      ) {
        throw new ConflictError(
          'Reservation holding window has expired and can no longer be confirmed'
        );
      }

      const updated = await tx.registration.update({
        where: { id: registrationId },
        data: {
          status: targetStatus,
          ...(targetStatus === RegistrationStatus.CONFIRMED
            ? { confirmedAt: now }
            : {}),
          ...(targetStatus === RegistrationStatus.CHECKED_IN
            ? { checkedInAt: now }
            : {}),
          ...(targetStatus === RegistrationStatus.CANCELLED
            ? { cancelledAt: now }
            : {}),
        },
      });

      await tx.registrationHistory.create({
        data: {
          registrationId,
          entryType: HistoryEntryType.STATUS_CHANGE,
          fromStatus: current.status,
          toStatus: targetStatus,
          note: cleanNote,
          actorId: viewer.id,
          actorType: ActorType.USER,
        },
      });

      if (targetStatus === RegistrationStatus.CANCELLED) {
        await promoteWaitlistInTransaction(tx, {
          sessionId: session.id,
          capacity: session.capacity,
          reservationHoldMinutes: session.reservationHoldMinutes,
          defaultHoldMinutes: holdMinutes,
          actorId: viewer.id,
          actorType: ActorType.USER,
          now,
        });
      }

      await recalculateSessionAlert(tx, session.id, session.capacity);

      return updated;
    });
  }

  async function listRegistrations(
    viewer: SafeUser,
    query: ListRegistrationsQuery = {}
  ) {
    const page = Math.max(1, query.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, query.pageSize ?? 20));
    const skip = (page - 1) * pageSize;

    const isStaff = viewer.role === UserRole.STAFF;
    const includeArchived = !isStaff && query.includeArchived === true;
    const search = query.search?.trim();
    const email = query.email?.trim();

    const sessionFilter: Prisma.SessionWhereInput = {
      ...(query.eventId ? { eventId: query.eventId } : {}),
      ...(includeArchived ? {} : { event: { isArchived: false } }),
      ...(isStaff
        ? { staffAssignments: { some: { userId: viewer.id } } }
        : {}),
    };

    const where: Prisma.RegistrationWhereInput = {
      ...(query.sessionId ? { sessionId: query.sessionId } : {}),
      ...(query.status && query.status.length > 0
        ? { status: { in: query.status } }
        : {}),
      ...(email
        ? { attendeeEmail: { contains: email, mode: 'insensitive' } }
        : {}),
      ...(search
        ? {
            OR: [
              { attendeeName: { contains: search, mode: 'insensitive' } },
              { attendeeEmail: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
      session: sessionFilter,
    };

    const sortOrder = query.sortOrder ?? 'desc';
    const orderBy: Prisma.RegistrationOrderByWithRelationInput[] =
      query.sortBy === 'status'
        ? [{ status: sortOrder }, { reservedAt: 'desc' }]
        : query.sortBy === 'session'
          ? [
              { session: { title: sortOrder } },
              { session: { startTime: sortOrder } },
              { reservedAt: 'desc' },
            ]
          : [{ reservedAt: sortOrder }];

    const [items, totalItems] = await prisma.$transaction([
      prisma.registration.findMany({
        where,
        orderBy,
        skip,
        take: pageSize,
        include: {
          session: {
            select: {
              id: true,
              title: true,
              startTime: true,
              durationMinutes: true,
              location: true,
              capacity: true,
              event: {
                select: {
                  id: true,
                  name: true,
                  timezone: true,
                  isArchived: true,
                },
              },
            },
          },
        },
      }),
      prisma.registration.count({ where }),
    ]);

    return {
      items,
      pagination: {
        page,
        pageSize,
        totalItems,
        totalPages: totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize),
      },
    };
  }

  async function assertRegistrationReadAccess(
    registrationId: string,
    viewer: SafeUser
  ) {
    const registration = await prisma.registration.findUnique({
      where: { id: registrationId },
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

    if (!registration) {
      throw new NotFoundError('Registration not found');
    }

    if (viewer.role === UserRole.STAFF) {
      const assigned =
        Array.isArray(registration.session.staffAssignments) &&
        registration.session.staffAssignments.length > 0;
      if (registration.session.event.isArchived || !assigned) {
        throw new ForbiddenError('You do not have access to this registration');
      }
    }

    return registration;
  }

  async function getRegistrationHistory(registrationId: string, viewer: SafeUser) {
    await assertRegistrationReadAccess(registrationId, viewer);

    return prisma.registrationHistory.findMany({
      where: { registrationId },
      orderBy: { createdAt: 'asc' },
      include: {
        actor: { select: SAFE_USER_SELECT },
      },
    });
  }

  async function addRegistrationNote(
    registrationId: string,
    note: string,
    viewer: SafeUser
  ) {
    const registration = await assertRegistrationReadAccess(registrationId, viewer);
    if (registration.session.event.isArchived) {
      throw new ConflictError(
        'Cannot add notes to registrations in an archived event'
      );
    }

    return prisma.registrationHistory.create({
      data: {
        registrationId,
        entryType: HistoryEntryType.NOTE,
        fromStatus: null,
        toStatus: null,
        note: note.trim(),
        actorId: viewer.id,
        actorType: ActorType.USER,
      },
      include: {
        actor: { select: SAFE_USER_SELECT },
      },
    });
  }

  async function updateRegistrationTicket(
    registrationId: string,
    ticketTier: TicketTier,
    viewer: SafeUser
  ) {
    if (viewer.role !== UserRole.ORGANIZER) {
      throw new ForbiddenError('Only organizers can change attendee ticket tiers');
    }

    return prisma.$transaction(async (tx) => {
      const lockedRegs = await tx.$queryRaw<
        Array<{
          id: string;
          status: RegistrationStatus;
          ticketTier: TicketTier;
          ticketPriceInr: number;
          isArchived: boolean;
        }>
      >`
        SELECT r.id, r.status, r."ticketTier", r."ticketPriceInr", e."isArchived"
        FROM "Registration" r
        JOIN "Session" s ON s.id = r."sessionId"
        JOIN "Event" e ON e.id = s."eventId"
        WHERE r.id = ${registrationId}::uuid
        FOR UPDATE OF r
      `;

      const current = lockedRegs[0];
      if (!current) {
        throw new NotFoundError('Registration not found');
      }

      if (current.isArchived) {
        throw new ConflictError(
          'Cannot modify registrations belonging to an archived event'
        );
      }

      if (
        current.status === RegistrationStatus.CANCELLED ||
        current.status === RegistrationStatus.EXPIRED
      ) {
        throw new ConflictError(
          `Cannot change ticket for a ${current.status} registration`
        );
      }

      if (current.ticketTier === ticketTier) {
        return tx.registration.findUniqueOrThrow({ where: { id: registrationId } });
      }

      const nextPriceInr = getTicketPriceInr(ticketTier);

      const updated = await tx.registration.update({
        where: { id: registrationId },
        data: {
          ticketTier,
          ticketPriceInr: nextPriceInr,
        },
      });

      await tx.registrationHistory.create({
        data: {
          registrationId,
          entryType: HistoryEntryType.NOTE,
          fromStatus: null,
          toStatus: null,
          note: `Ticket changed from Rs. ${current.ticketPriceInr} (${current.ticketTier}) to Rs. ${nextPriceInr} (${ticketTier})`,
          actorId: viewer.id,
          actorType: ActorType.USER,
        },
      });

      return updated;
    });
  }

  return {
    createRegistration,
    transitionRegistration,
    listRegistrations,
    getRegistrationHistory,
    addRegistrationNote,
    updateRegistrationTicket,
  };
}
