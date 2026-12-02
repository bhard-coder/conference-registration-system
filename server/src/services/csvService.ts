import { parse } from 'csv-parse/sync';
import { TicketTier, UserRole } from '@prisma/client';
import { z } from 'zod';
import { getEnv } from '../config/env.js';
import { parseTicketTierInput } from '../domain/tickets.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import type { SafeUser } from '../types/auth.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';
import { createRegistrationService } from './registrationService.js';

export type CsvImportOutcome = 'created' | 'duplicate' | 'rejected';

export interface CsvImportRowResult {
  rowNumber: number;
  name: string;
  email: string;
  outcome: CsvImportOutcome;
  reason?: string;
  registrationId?: string;
  ticketTier?: TicketTier;
  ticketPriceInr?: number;
}

const TICKET_HEADER_ALIASES = new Set([
  'ticket',
  'tickets',
  'tickettier',
  'tickettype',
  'ticketprice',
  'ticketpriceinr',
  'ticketpreference',
  'ticketoption',
  'tier',
  'price',
  'priceinr',
  'amount',
  'fee',
]);

function extractTicketColumnValue(record: Record<string, unknown>): string {
  for (const [key, value] of Object.entries(record)) {
    const normalizedKey = key.toLowerCase().replace(/[\s_\-()]+/g, '');
    if (TICKET_HEADER_ALIASES.has(normalizedKey)) {
      const trimmed = String(value ?? '').trim();
      if (trimmed) {
        return trimmed;
      }
    }
  }
  return '';
}

export interface CsvImportResult {
  summary: {
    totalRows: number;
    createdCount: number;
    duplicateCount: number;
    rejectedCount: number;
  };
  rows: CsvImportRowResult[];
}

const rowValidationSchema = z.object({
  name: z.string().trim().min(1, 'Attendee name is required').max(150, 'Attendee name exceeds 150 characters'),
  email: z.string().trim().email('Invalid email address').max(255, 'Email exceeds 255 characters'),
});

function escapeCsvCell(raw: string | null | undefined): string {
  const val = raw ?? '';
  const neutralized = /^[=+\-@\t\r]/.test(val) ? `'${val}` : val;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function createCsvService(
  prisma: AppPrismaClient = getPrisma(),
  holdMinutes: number = getEnv().RESERVATION_HOLD_MINUTES
) {
  const registrationService = createRegistrationService(prisma, holdMinutes);

  async function importSessionRegistrationsCsv(
    sessionId: string,
    csvBuffer: Buffer,
    viewer: SafeUser
  ): Promise<CsvImportResult> {
    const text = csvBuffer.toString('utf8');
    if (!text.trim()) {
      throw new BadRequestError('CSV file is empty');
    }

    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      include: { event: { select: { isArchived: true } } },
    });
    if (!session) {
      throw new NotFoundError('Session not found');
    }
    if (session.event.isArchived) {
      throw new ConflictError('Cannot import registrations for an archived event');
    }

    let parsedHeaders: string[] = [];
    let records: Array<Record<string, unknown>>;

    try {
      records = parse(csvBuffer, {
        bom: true,
        skip_empty_lines: true,
        trim: true,
        relax_column_count: true,
        columns: (header: string[]) => {
          parsedHeaders = header.map((h) => h.trim().toLowerCase());
          return parsedHeaders;
        },
      }) as Array<Record<string, unknown>>;
    } catch (error) {
      throw new BadRequestError(
        `Malformed CSV file: ${error instanceof Error ? error.message : 'Unable to parse CSV'}`
      );
    }

    if (!parsedHeaders.includes('name') || !parsedHeaders.includes('email')) {
      throw new BadRequestError('CSV must contain "name" and "email" header columns');
    }

    const rows: CsvImportRowResult[] = [];
    let createdCount = 0;
    let duplicateCount = 0;
    let rejectedCount = 0;

    for (let i = 0; i < records.length; i += 1) {
      const record = records[i];
      const rowNumber = i + 2;
      const rawName = String(record.name ?? '').trim();
      const rawEmail = String(record.email ?? '').trim();
      const rawTicket = extractTicketColumnValue(record);

      const validated = rowValidationSchema.safeParse({
        name: rawName,
        email: rawEmail,
      });

      if (!validated.success) {
        const reason = validated.error.issues.map((iss) => iss.message).join('; ');
        rejectedCount += 1;
        rows.push({
          rowNumber,
          name: rawName,
          email: rawEmail,
          outcome: 'rejected',
          reason,
        });
        continue;
      }

      const parsedTicketTier = parseTicketTierInput(rawTicket);
      if (rawTicket && !parsedTicketTier) {
        rejectedCount += 1;
        rows.push({
          rowNumber,
          name: validated.data.name,
          email: validated.data.email.toLowerCase(),
          outcome: 'rejected',
          reason:
            'Invalid ticket tier; expected SESSION_ONLY, SESSION_WITH_QA, SESSION_QA_AND_FOOD, or 100/200/300',
        });
        continue;
      }

      try {
        const registration = await registrationService.createRegistration(
          sessionId,
          {
            attendeeName: validated.data.name,
            attendeeEmail: validated.data.email,
            ticketTier: parsedTicketTier,
            note: 'Imported via CSV',
          },
          viewer
        );
        createdCount += 1;
        rows.push({
          rowNumber,
          name: registration.attendeeName,
          email: registration.attendeeEmail,
          outcome: 'created',
          registrationId: registration.id,
          ticketTier: registration.ticketTier,
          ticketPriceInr: registration.ticketPriceInr,
        });
      } catch (error) {
        if (error instanceof ConflictError) {
          if (/already exists/i.test(error.message)) {
            duplicateCount += 1;
            rows.push({
              rowNumber,
              name: validated.data.name,
              email: validated.data.email.toLowerCase(),
              outcome: 'duplicate',
              reason: error.message,
            });
          } else {
            rejectedCount += 1;
            rows.push({
              rowNumber,
              name: validated.data.name,
              email: validated.data.email.toLowerCase(),
              outcome: 'rejected',
              reason: error.message,
            });
          }
        } else {
          rejectedCount += 1;
          rows.push({
            rowNumber,
            name: validated.data.name,
            email: validated.data.email.toLowerCase(),
            outcome: 'rejected',
            reason: error instanceof Error ? error.message : 'Unable to process row',
          });
        }
      }
    }

    return {
      summary: {
        totalRows: records.length,
        createdCount,
        duplicateCount,
        rejectedCount,
      },
      rows,
    };
  }

  async function exportSessionRegistrationsCsv(
    sessionId: string,
    viewer: SafeUser
  ): Promise<string> {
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
        throw new ForbiddenError('You do not have access to export this session');
      }
    }

    const registrations = await prisma.registration.findMany({
      where: { sessionId },
      orderBy: { reservedAt: 'asc' },
    });

    const header = [
      'Attendee Name',
      'Email',
      'Status',
      'Reserved At',
      'Confirmed At',
      'Checked In At',
      'Cancelled At',
      'Expired At',
      'Ticket Tier',
      'Ticket Price (INR)',
    ].join(',');

    const lines = registrations.map((r) =>
      [
        escapeCsvCell(r.attendeeName),
        escapeCsvCell(r.attendeeEmail),
        escapeCsvCell(r.status),
        escapeCsvCell(r.reservedAt.toISOString()),
        escapeCsvCell(r.confirmedAt?.toISOString() ?? ''),
        escapeCsvCell(r.checkedInAt?.toISOString() ?? ''),
        escapeCsvCell(r.cancelledAt?.toISOString() ?? ''),
        escapeCsvCell(r.expiredAt?.toISOString() ?? ''),
        escapeCsvCell(r.ticketTier),
        escapeCsvCell(String(r.ticketPriceInr)),
      ].join(',')
    );

    return [header, ...lines].join('\r\n');
  }

  return {
    importSessionRegistrationsCsv,
    exportSessionRegistrationsCsv,
  };
}
