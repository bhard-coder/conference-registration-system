function extractDateTimeParts(
  date: Date,
  options: Intl.DateTimeFormatOptions
): Record<string, string> {
  const formatter = new Intl.DateTimeFormat('en-US', options);
  const parts: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      parts[part.type] = part.value;
    }
  }
  return parts;
}

function getZonedParts(date: Date, timezone: string): Record<string, string> {
  return extractDateTimeParts(date, {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
}

function formatUtcDateTimeFallback(date: Date): string {
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = String(date.getUTCFullYear());
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const min = String(date.getUTCMinutes()).padStart(2, '0');
  return `${dd}-${mm}-${yyyy}, ${hh}:${min} UTC`;
}

export function formatCalendarDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) {
    return value;
  }
  const [, year, month, day] = match;
  return `${day}-${month}-${year}`;
}

export function formatSessionTimeInZone(isoString: string, timezone: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  try {
    const p = extractDateTimeParts(date, {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZoneName: 'short',
    });
    const period = p.dayPeriod ? ` ${p.dayPeriod}` : '';
    const tz = p.timeZoneName ? ` ${p.timeZoneName}` : '';
    return `${p.day}-${p.month}-${p.year}, ${p.hour}:${p.minute}${period}${tz}`;
  } catch {
    return formatUtcDateTimeFallback(date);
  }
}

export function formatLocalDateTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  try {
    const p = extractDateTimeParts(date, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
    const period = p.dayPeriod ? ` ${p.dayPeriod}` : '';
    return `${p.day}-${p.month}-${p.year}, ${p.hour}:${p.minute}${period}`;
  } catch {
    return formatUtcDateTimeFallback(date);
  }
}

export function isoToZonedDateTimeInput(isoString: string, timezone: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  try {
    const p = getZonedParts(date, timezone);
    return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
  } catch {
    return date.toISOString().slice(0, 16);
  }
}

/**
 * Converts a YYYY-MM-DDTHH:mm wall-clock string in the given IANA timezone
 * into a UTC ISO-8601 string.
 */
export function zonedDateTimeInputToIso(dateTimeLocal: string, timezone: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(dateTimeLocal.trim());
  if (!match) {
    throw new Error('Please enter a valid date and time');
  }
  const [, y, m, d, hh, mm] = match;
  const targetAsUtcMs = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0);

  let guess = targetAsUtcMs;
  for (let i = 0; i < 3; i += 1) {
    const p = getZonedParts(new Date(guess), timezone);
    const zonedAsUtcMs = Date.UTC(
      Number(p.year),
      Number(p.month) - 1,
      Number(p.day),
      Number(p.hour),
      Number(p.minute),
      0
    );
    const diff = targetAsUtcMs - zonedAsUtcMs;
    if (diff === 0) break;
    guess += diff;
  }

  return new Date(guess).toISOString();
}
