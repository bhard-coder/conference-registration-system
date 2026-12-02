import {
  ActorType,
  HistoryEntryType,
  RegistrationStatus,
  WaitlistStatus,
} from '@prisma/client';
import type { AppPrismaClient } from '../lib/prisma.js';
import { ACTIVE_REGISTRATION_STATUSES } from './alertHelper.js';

type PrismaTransactionClient = Parameters<
  Parameters<AppPrismaClient['$transaction']>[0]
>[0];

export interface PromoteWaitlistOptions {
  sessionId: string;
  capacity: number;
  reservationHoldMinutes: number | null;
  defaultHoldMinutes: number;
  actorId: string | null;
  actorType: ActorType;
  now?: Date;
}

/**
 * FIFO auto-promotion of WAITING waitlist entries into RESERVED registrations.
 * Must be called inside a transaction holding `FOR UPDATE` on the parent Session row.
 */
export async function promoteWaitlistInTransaction(
  tx: PrismaTransactionClient | AppPrismaClient,
  options: PromoteWaitlistOptions
) {
  const occupied = await tx.registration.count({
    where: {
      sessionId: options.sessionId,
      status: { in: ACTIVE_REGISTRATION_STATUSES },
    },
  });

  let available = options.capacity - occupied;
  if (available <= 0) {
    return [];
  }

  const candidates = await tx.sessionWaitlistEntry.findMany({
    where: {
      sessionId: options.sessionId,
      status: WaitlistStatus.WAITING,
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });

  if (candidates.length === 0) {
    return [];
  }

  const now = options.now ?? new Date();
  const effectiveHoldMinutes =
    options.reservationHoldMinutes ?? options.defaultHoldMinutes;
  const expiresAt = new Date(now.getTime() + effectiveHoldMinutes * 60_000);
  const promotedRegistrations = [];

  for (const entry of candidates) {
    if (available <= 0) {
      break;
    }

    const existingActive = await tx.registration.findFirst({
      where: {
        sessionId: options.sessionId,
        attendeeEmail: entry.attendeeEmail,
        status: { in: ACTIVE_REGISTRATION_STATUSES },
      },
      select: { id: true },
    });

    if (existingActive) {
      await tx.sessionWaitlistEntry.update({
        where: { id: entry.id },
        data: { status: WaitlistStatus.REMOVED },
      });
      continue;
    }

    const registration = await tx.registration.create({
      data: {
        sessionId: options.sessionId,
        attendeeName: entry.attendeeName,
        attendeeEmail: entry.attendeeEmail,
        ticketTier: entry.ticketTier,
        ticketPriceInr: entry.ticketPriceInr,
        status: RegistrationStatus.RESERVED,
        reservedAt: now,
        expiresAt,
        createdById: options.actorId ?? entry.createdById,
      },
    });

    await tx.registrationHistory.create({
      data: {
        registrationId: registration.id,
        entryType: HistoryEntryType.CREATED,
        fromStatus: null,
        toStatus: RegistrationStatus.RESERVED,
        note: 'Automatically promoted from waiting list',
        actorId: options.actorId,
        actorType: options.actorType,
      },
    });

    await tx.sessionWaitlistEntry.update({
      where: { id: entry.id },
      data: {
        status: WaitlistStatus.PROMOTED,
        promotedRegistrationId: registration.id,
        promotedAt: now,
      },
    });

    promotedRegistrations.push(registration);
    available -= 1;
  }

  return promotedRegistrations;
}
