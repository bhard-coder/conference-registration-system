import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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

  it('renders registrations with ticket badges, Organizer ticket change, status actions, and ticket tier selection', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: {
        id: 'org-1',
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
    vi.spyOn(eventsApi, 'listEvents').mockResolvedValue([]);
    vi.spyOn(eventsApi, 'listSessions').mockResolvedValue([
      {
        id: 'sess-1',
        eventId: 'ev-1',
        title: 'Keynote',
        startTime: '2026-08-01T10:00:00Z',
        durationMinutes: 60,
        location: 'Main Hall',
        capacity: 10,
        occupiedSeats: 1,
        remainingSeats: 9,
        capacityAlert: null,
        createdAt: '',
        updatedAt: '',
        event: {
          id: 'ev-1',
          name: 'Tech Conf',
          timezone: 'UTC',
          startDate: '2026-08-01',
          endDate: '2026-08-02',
          venue: 'Main',
          isArchived: false,
        },
      },
    ]);
    vi.spyOn(regApi, 'listRegistrations').mockResolvedValue({
      items: [
        {
          id: 'reg-1',
          sessionId: 'sess-1',
          attendeeName: 'Jane Doe',
          attendeeEmail: 'jane@example.com',
          ticketTier: 'SESSION_WITH_QA',
          ticketPriceInr: 200,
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
    const createSpy = vi.spyOn(regApi, 'createRegistration').mockResolvedValue({
      id: 'reg-2',
      sessionId: 'sess-1',
      attendeeName: 'Sam',
      attendeeEmail: 'sam@example.com',
      ticketTier: 'SESSION_QA_AND_FOOD',
      ticketPriceInr: 300,
      status: 'RESERVED',
      reservedAt: '2026-08-01T10:05:00Z',
      expiresAt: '2026-08-01T10:35:00Z',
      confirmedAt: null,
      checkedInAt: null,
      cancelledAt: null,
      expiredAt: null,
      createdAt: '2026-08-01T10:05:00Z',
      updatedAt: '2026-08-01T10:05:00Z',
    });

    const updateTicketSpy = vi
      .spyOn(regApi, 'updateRegistrationTicket')
      .mockResolvedValue({
        id: 'reg-1',
        sessionId: 'sess-1',
        attendeeName: 'Jane Doe',
        attendeeEmail: 'jane@example.com',
        ticketTier: 'SESSION_QA_AND_FOOD',
        ticketPriceInr: 300,
        status: 'RESERVED',
        reservedAt: '2026-08-01T10:00:00Z',
        expiresAt: '2026-08-01T10:30:00Z',
        confirmedAt: null,
        checkedInAt: null,
        cancelledAt: null,
        expiredAt: null,
        createdAt: '2026-08-01T10:00:00Z',
        updatedAt: '2026-08-01T10:00:00Z',
      });

    render(
      <MemoryRouter>
        <RegistrationsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    });

    expect(
      screen.getByText('Rs. 200 — Session + Speaker Q&A', {
        selector: '.ticket-badge',
      })
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Change ticket for Jane Doe'), {
      target: { value: 'SESSION_QA_AND_FOOD' },
    });
    await waitFor(() => {
      expect(updateTicketSpy).toHaveBeenCalledWith('reg-1', 'SESSION_QA_AND_FOOD');
    });
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check In' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Register Attendee' }));
    fireEvent.change(screen.getByLabelText('Attendee Name'), {
      target: { value: 'Sam' },
    });
    fireEvent.change(screen.getByLabelText('Attendee Email'), {
      target: { value: 'sam@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Ticket tier'), {
      target: { value: 'SESSION_QA_AND_FOOD' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reserve Seat' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith('sess-1', {
        attendeeName: 'Sam',
        attendeeEmail: 'sam@example.com',
        ticketTier: 'SESSION_QA_AND_FOOD',
        note: undefined,
      });
    });
  });
});
