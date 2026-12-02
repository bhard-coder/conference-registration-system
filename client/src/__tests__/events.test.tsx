import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as eventsApi from '../api/events';
import * as AuthContext from '../context/AuthContext';
import { EventsPage } from '../pages/EventsPage';

describe('Phase 3 UI — EventsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders events, Organizer controls, and country/timezone select dropdown on create', async () => {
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
    expect(screen.getByText(/15-06-2026 to 16-06-2026/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-06-15 to 2026-06-16/)).not.toBeInTheDocument();

    const newBtn = screen.getByRole('button', { name: 'New Event' });
    expect(newBtn).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Archive' })).toBeInTheDocument();

    fireEvent.click(newBtn);
    const tzSelect = screen.getByLabelText('Create event timezone');
    expect(tzSelect.tagName).toBe('SELECT');
    expect(
      screen.getByRole('option', { name: /India — Kolkata/i })
    ).toBeInTheDocument();
  });

  it('removes restored event from the Archived list view', async () => {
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

    let archived = true;
    vi.spyOn(eventsApi, 'listEvents').mockImplementation(async (opts) => {
      const archivedOnly =
        typeof opts === 'object' && opts !== null && opts.archivedOnly === true;
      if (archivedOnly) {
        return archived
          ? [
              {
                id: 'ev-arch',
                name: 'Old Summit',
                description: 'Archived event',
                timezone: 'Asia/Kolkata',
                startDate: '2026-05-01',
                endDate: '2026-05-02',
                venue: 'Hall B',
                isArchived: true,
                archivedAt: '2026-05-10T00:00:00Z',
                createdAt: '',
                updatedAt: '',
                sessionCount: 0,
              },
            ]
          : [];
      }
      return [];
    });

    vi.spyOn(eventsApi, 'restoreEvent').mockImplementation(async () => {
      archived = false;
      return {
        id: 'ev-arch',
        name: 'Old Summit',
        description: 'Archived event',
        timezone: 'Asia/Kolkata',
        startDate: '2026-05-01',
        endDate: '2026-05-02',
        venue: 'Hall B',
        isArchived: false,
        archivedAt: null,
        createdAt: '',
        updatedAt: '',
      };
    });

    render(
      <MemoryRouter>
        <EventsPage />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: 'Archived' }));
    await waitFor(() => {
      expect(screen.getByText('Old Summit')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      expect(screen.queryByText('Old Summit')).not.toBeInTheDocument();
    });
    expect(screen.getByText('No archived events')).toBeInTheDocument();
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
    expect(screen.getByText(/15-06-2026 to 16-06-2026/)).toBeInTheDocument();
    expect(screen.queryByText(/2026-06-15 to 2026-06-16/)).not.toBeInTheDocument();

    expect(screen.queryByRole('button', { name: 'New Event' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Archive' })).not.toBeInTheDocument();
  });
});
