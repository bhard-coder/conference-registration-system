import { useMemo } from 'react';

interface TimezoneOption {
  value: string;
  label: string;
}

const COMMON_COUNTRY_TIMEZONES: TimezoneOption[] = [
  { value: 'UTC', label: 'UTC — Coordinated Universal Time' },
  { value: 'Asia/Kolkata', label: 'India — Kolkata (Asia/Kolkata)' },
  { value: 'America/New_York', label: 'United States — Eastern (America/New_York)' },
  { value: 'America/Chicago', label: 'United States — Central (America/Chicago)' },
  { value: 'America/Denver', label: 'United States — Mountain (America/Denver)' },
  { value: 'America/Los_Angeles', label: 'United States — Pacific (America/Los_Angeles)' },
  { value: 'America/Toronto', label: 'Canada — Eastern (America/Toronto)' },
  { value: 'America/Vancouver', label: 'Canada — Pacific (America/Vancouver)' },
  { value: 'Europe/London', label: 'United Kingdom — London (Europe/London)' },
  { value: 'Europe/Berlin', label: 'Germany — Berlin (Europe/Berlin)' },
  { value: 'Europe/Paris', label: 'France — Paris (Europe/Paris)' },
  { value: 'Europe/Amsterdam', label: 'Netherlands — Amsterdam (Europe/Amsterdam)' },
  { value: 'Asia/Dubai', label: 'UAE — Dubai (Asia/Dubai)' },
  { value: 'Asia/Singapore', label: 'Singapore (Asia/Singapore)' },
  { value: 'Asia/Tokyo', label: 'Japan — Tokyo (Asia/Tokyo)' },
  { value: 'Asia/Seoul', label: 'South Korea — Seoul (Asia/Seoul)' },
  { value: 'Australia/Sydney', label: 'Australia — Sydney (Australia/Sydney)' },
  { value: 'Australia/Melbourne', label: 'Australia — Melbourne (Australia/Melbourne)' },
  { value: 'America/Sao_Paulo', label: 'Brazil — Sao Paulo (America/Sao_Paulo)' },
  { value: 'Africa/Johannesburg', label: 'South Africa — Johannesburg (Africa/Johannesburg)' },
];

export function getDefaultTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function getAllSupportedTimezones(): string[] {
  try {
    const intlWithSupported = Intl as typeof Intl & {
      supportedValuesOf?: (key: 'timeZone') => string[];
    };
    if (typeof intlWithSupported.supportedValuesOf === 'function') {
      return intlWithSupported.supportedValuesOf('timeZone');
    }
  } catch {
    // Fallback below
  }
  return [];
}

export function TimezoneSelect({
  value,
  onChange,
  id,
  ariaLabel,
}: {
  value: string;
  onChange: (nextTimezone: string) => void;
  id?: string;
  ariaLabel?: string;
}) {
  const { otherZones, hasCustomValue } = useMemo(() => {
    const commonSet = new Set(COMMON_COUNTRY_TIMEZONES.map((z) => z.value));
    const allZones = getAllSupportedTimezones();
    const filtered = allZones.filter((z) => !commonSet.has(z));
    const allSet = new Set([...commonSet, ...filtered]);
    return {
      otherZones: filtered,
      hasCustomValue: Boolean(value) && !allSet.has(value),
    };
  }, [value]);

  return (
    <select
      id={id}
      aria-label={ariaLabel}
      required
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {hasCustomValue && <option value={value}>{value}</option>}
      <optgroup label="Common Countries & Timezones">
        {COMMON_COUNTRY_TIMEZONES.map((tz) => (
          <option key={tz.value} value={tz.value}>
            {tz.label}
          </option>
        ))}
      </optgroup>
      {otherZones.length > 0 && (
        <optgroup label="All Timezones">
          {otherZones.map((tz) => (
            <option key={tz} value={tz}>
              {tz}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}
