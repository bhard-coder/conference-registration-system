import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CapacityMeter } from '../components/CapacityMeter';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { StatusBadge } from '../components/StatusBadge';
import {
  formatCalendarDate,
  formatLocalDateTime,
  formatSessionTimeInZone,
} from '../utils/dateFormat';

describe('Phase 1 — Reusable UI Components', () => {
  it('renders loading, error, and empty states', () => {
    render(
      <>
        <LoadingState message="Fetching sessions..." />
        <ErrorState message="Network error" />
        <EmptyState title="No sessions yet" description="Create a session to get started." />
      </>
    );

    expect(screen.getByText('Fetching sessions...')).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Network error');
    expect(screen.getByText('No sessions yet')).toBeInTheDocument();
  });

  it('renders registration status badges and full capacity indicator', () => {
    render(
      <>
        <StatusBadge status="RESERVED" />
        <StatusBadge status="CHECKED_IN" />
        <CapacityMeter occupied={20} capacity={20} />
      </>
    );

    expect(screen.getByText('Reserved')).toBeInTheDocument();
    expect(screen.getByText('Checked In')).toBeInTheDocument();
    expect(screen.getByText('20 / 20 seats')).toBeInTheDocument();
    expect(screen.getByText('Full')).toBeInTheDocument();
  });

  it('formats calendar dates and datetimes as dd-mm-yyyy', () => {
    expect(formatCalendarDate('2026-06-15')).toBe('15-06-2026');
    expect(formatSessionTimeInZone('2026-06-15T09:30:00Z', 'UTC')).toMatch(
      /^15-06-2026, 09:30 AM\b/
    );
    expect(formatLocalDateTime('2026-06-15T09:30:00Z')).toMatch(
      /^\d{2}-\d{2}-\d{4}, \d{2}:\d{2} (AM|PM)$/
    );
  });
});
