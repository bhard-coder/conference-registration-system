import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as eventsApi from '../api/events';
import * as AuthContext from '../context/AuthContext';
import { EventsPage } from '../pages/EventsPage';

describe('Phase 3 UI — EventsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders events and displays Organizer controls for Organizers', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: {
        id: '1',
        email: 'org@test.local',
        name: 'Org',
        role: 'ORGANIZER',
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      isLoading: false,
      isOrganizer: true,
      isStaff: false,
      login: vi.fn(),
      logout: vi.fn(),
    });

    vi.spyOn(eventsApi, 'listEvents').mockResolvedValue([
      {
        id: 'ev-1',
        name: 'Global Summit',
        description: 'Annual conference',
        timezone: 'America/New_York',
        startDate: '2026-06-15',
        endDate: '2026-06-16',
        venue: 'Main Hall',
        isArchived: false,
        archivedAt: null,
        createdAt: '',
        updatedAt: '',
        sessionCount: 2,
      },
    ]);

    render(
      <MemoryRouter>
        <EventsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Global Summit')).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: 'New Event' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument();
  });

  it('hides Organizer mutation controls for Staff', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: {
        id: '2',
        email: 'staff@test.local',
        name: 'Staff',
        role: 'STAFF',
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      isLoading: false,
      isOrganizer: false,
      isStaff: true,
      login: vi.fn(),
      logout: vi.fn(),
    });

    vi.spyOn(eventsApi, 'listEvents').mockResolvedValue([
      {
        id: 'ev-1',
        name: 'Global Summit',
        description: 'Annual conference',
        timezone: 'America/New_York',
        startDate: '2026-06-15',
        endDate: '2026-06-16',
        venue: 'Main Hall',
        isArchived: false,
        archivedAt: null,
        createdAt: '',
        updatedAt: '',
        sessionCount: 1,
      },
    ]);

    render(
      <MemoryRouter>
        <EventsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Global Summit')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: 'New Event' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
  });
});
