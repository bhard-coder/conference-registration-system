import { isValidIanaTimezone } from '../config/env.js';
import { BadRequestError } from '../utils/errors.js';

const CALENDAR_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_SESSION_DURATION_MINUTES = 1440;

export function parseCalendarDate(value: string): Date {
  const trimmed = value.trim();
  if (!CALENDAR_DATE_REGEX.test(trimmed)) {
    throw new BadRequestError(`Invalid calendar date "${value}"; expected YYYY-MM-DD`);
  }
  const parsed = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
    throw new BadRequestError(`Invalid calendar date "${value}"`);
  }
  return parsed;
}

export function formatCalendarDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function assertValidIanaTimezone(timezone: string): string {
  const trimmed = timezone.trim();
  if (!trimmed || !isValidIanaTimezone(trimmed)) {
    throw new BadRequestError(`Invalid IANA timezone "${timezone}"`);
  }
  return trimmed;
}

export function assertValidEventDateRange(startDateStr: string, endDateStr: string): {
  startDate: Date;
  endDate: Date;
} {
  const startDate = parseCalendarDate(startDateStr);
  const endDate = parseCalendarDate(endDateStr);
  if (formatCalendarDate(endDate) < formatCalendarDate(startDate)) {
    throw new BadRequestError('Event endDate must be on or after startDate');
  }
  return { startDate, endDate };
}

function getZonedParts(instant: Date, timezone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(instant);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  return map;
}

export function toLocalCalendarDate(instant: Date, timezone: string): string {
  assertValidIanaTimezone(timezone);
  const parts = getZonedParts(instant, timezone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function isLocalMidnight(instant: Date, timezone: string): boolean {
  if (instant.getUTCMilliseconds() !== 0) {
    return false;
  }
  const parts = getZonedParts(instant, timezone);
  return parts.hour === '00' && parts.minute === '00' && parts.second === '00';
}

function toDisplayDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return isoDate;
  }
  const [, year, month, day] = match;
  return `${day}-${month}-${year}`;
}

export function assertSessionWithinEventDates(
  startTime: Date,
  durationMinutes: number,
  event: { startDate: Date; endDate: Date; timezone: string }
): void {
  if (Number.isNaN(startTime.getTime())) {
    throw new BadRequestError('Invalid session startTime');
  }
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 1 ||
    durationMinutes > MAX_SESSION_DURATION_MINUTES
  ) {
    throw new BadRequestError(
      `Session durationMinutes must be an integer between 1 and ${MAX_SESSION_DURATION_MINUTES}`
    );
  }

  const endTime = new Date(startTime.getTime() + durationMinutes * 60_000);
  const startLocal = toLocalCalendarDate(startTime, event.timezone);
  const endLocal = isLocalMidnight(endTime, event.timezone)
    ? toLocalCalendarDate(new Date(endTime.getTime() - 1), event.timezone)
    : toLocalCalendarDate(endTime, event.timezone);

  const eventStart = formatCalendarDate(event.startDate);
  const eventEnd = formatCalendarDate(event.endDate);

  if (startLocal < eventStart || endLocal > eventEnd) {
    throw new BadRequestError(
      `Session time (${toDisplayDate(startLocal)} to ${toDisplayDate(endLocal)} in ${event.timezone}) falls outside event dates (${toDisplayDate(eventStart)} to ${toDisplayDate(eventEnd)})`
    );
  }
}
