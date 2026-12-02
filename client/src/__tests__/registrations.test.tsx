import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as eventsApi from '../api/events';
import * as regApi from '../api/registrations';
import * as AuthContext from '../context/AuthContext';
import { LoginPage } from '../pages/LoginPage';
import { RegistrationsPage } from '../pages/RegistrationsPage';

describe('Phase 4 UI — Login Role Toggle & RegistrationsPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders Organizer / Check-in Staff role toggle on LoginPage without public signup', () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: null,
      isLoading: false,
      isOrganizer: false,
      isStaff: false,
      login: vi.fn(),
      logout: vi.fn(),
    });

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    );

    expect(screen.getByRole('button', { name: 'Organizer' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Check-in Staff' })).toBeInTheDocument();
    expect(screen.queryByText(/sign up/i)).not.toBeInTheDocument();
  });

  it('renders registrations with allowed status actions', async () => {
    vi.spyOn(eventsApi, 'listSessions').mockResolvedValue([]);
    vi.spyOn(regApi, 'listRegistrations').mockResolvedValue({
      items: [
        {
          id: 'reg-1',
          sessionId: 'sess-1',
          attendeeName: 'Jane Doe',
          attendeeEmail: 'jane@example.com',
          status: 'RESERVED',
          reservedAt: '2026-08-01T10:00:00Z',
          expiresAt: '2026-08-01T10:30:00Z',
          confirmedAt: null,
          checkedInAt: null,
          cancelledAt: null,
          expiredAt: null,
          createdAt: '2026-08-01T10:00:00Z',
          updatedAt: '2026-08-01T10:00:00Z',
          session: {
            id: 'sess-1',
            title: 'Keynote',
            startTime: '2026-08-01T10:00:00Z',
            durationMinutes: 60,
            location: 'Main Hall',
            capacity: 10,
            event: {
              id: 'ev-1',
              name: 'Tech Conf',
              timezone: 'UTC',
              isArchived: false,
            },
          },
        },
      ],
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: 1,
        totalPages: 1,
      },
    });

    render(
      <MemoryRouter>
        <RegistrationsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    });

    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check In' })).not.toBeInTheDocument();
  });
});
