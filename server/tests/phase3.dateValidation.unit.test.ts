import { describe, expect, it } from 'vitest';
import {
  assertSessionWithinEventDates,
  assertValidEventDateRange,
  assertValidIanaTimezone,
  parseCalendarDate,
} from '../src/domain/dateValidation.js';

describe('Phase 3 Unit — Event Date, Timezone & Session Boundary Validation', () => {
  it('validates calendar dates and event date ranges', () => {
    expect(parseCalendarDate('2026-06-15').toISOString()).toBe('2026-06-15T00:00:00.000Z');
    expect(() => parseCalendarDate('2026-02-30')).toThrow(/Invalid calendar date/);
    expect(() => parseCalendarDate('06/15/2026')).toThrow(/Invalid calendar date/);

    const range = assertValidEventDateRange('2026-06-15', '2026-06-15');
    expect(range.startDate.toISOString()).toBe('2026-06-15T00:00:00.000Z');

    expect(() => assertValidEventDateRange('2026-06-16', '2026-06-15')).toThrow(
      /on or after/i
    );
  });

  it('validates IANA timezones', () => {
    expect(assertValidIanaTimezone('America/New_York')).toBe('America/New_York');
    expect(assertValidIanaTimezone('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(() => assertValidIanaTimezone('Mars/Olympus')).toThrow(/Invalid IANA timezone/);
  });

  it('validates session startTime and duration against Event.timezone inclusive dates', () => {
    const nyEvent = {
      startDate: parseCalendarDate('2026-06-15'),
      endDate: parseCalendarDate('2026-06-15'),
      timezone: 'America/New_York', // EDT (UTC-4)
    };

    // 22:00 EDT on June 15 = 02:00Z on June 16; ends 23:00 EDT on June 15 -> valid!
    expect(() =>
      assertSessionWithinEventDates(new Date('2026-06-15T22:00:00-04:00'), 60, nyEvent)
    ).not.toThrow();

    // 23:00 EDT for 60 min ends exactly at 00:00 EDT June 16 midnight -> valid!
    expect(() =>
      assertSessionWithinEventDates(new Date('2026-06-15T23:00:00-04:00'), 60, nyEvent)
    ).not.toThrow();

    // 23:00 EDT for 90 min crosses past midnight to 00:30 EDT June 16 -> rejected!
    expect(() =>
      assertSessionWithinEventDates(new Date('2026-06-15T23:00:00-04:00'), 90, nyEvent)
    ).toThrow(/outside event dates/i);

    // 23:30 EDT on June 14 is before June 15 in NY -> rejected!
    expect(() =>
      assertSessionWithinEventDates(new Date('2026-06-14T23:30:00-04:00'), 60, nyEvent)
    ).toThrow(/outside event dates/i);

    // Invalid duration
    expect(() =>
      assertSessionWithinEventDates(new Date('2026-06-15T10:00:00-04:00'), 0, nyEvent)
    ).toThrow(/durationMinutes/);
    expect(() =>
      assertSessionWithinEventDates(new Date('2026-06-15T10:00:00-04:00'), 1441, nyEvent)
    ).toThrow(/durationMinutes/);
  });
});
