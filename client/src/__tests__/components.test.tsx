import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CapacityMeter } from '../components/CapacityMeter';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { StatusBadge } from '../components/StatusBadge';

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
});
