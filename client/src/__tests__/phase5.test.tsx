import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as eventsApi from '../api/events';
import * as regApi from '../api/registrations';
import * as waitlistApi from '../api/waitlist';
import * as AuthContext from '../context/AuthContext';
import { AssignedSessionsPage } from '../pages/AssignedSessionsPage';
import { RegistrationsPage } from '../pages/RegistrationsPage';
import { SessionDetailPage } from '../pages/SessionDetailPage';

describe('Phase 5 UI — Session Details, Assigned Sessions & Advanced Registrations', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders SessionDetailPage with assigned staff and Organizer-only assignment controls', async () => {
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

    vi.spyOn(eventsApi, 'getSessionById').mockResolvedValue({
      id: 'sess-1',
      eventId: 'ev-1',
      title: 'Architecture Workshop',
      startTime: '2026-09-01T10:00:00Z',
      durationMinutes: 60,
      location: 'Room 101',
      capacity: 25,
      occupiedSeats: 5,
      remainingSeats: 20,
      capacityAlert: null,
      createdAt: '',
      updatedAt: '',
      event: {
        id: 'ev-1',
        name: 'Spring Summit',
        timezone: 'UTC',
        startDate: '2026-09-01',
        endDate: '2026-09-02',
        venue: 'Hall A',
        isArchived: false,
      },
      assignedStaff: [
        {
          id: 'st-1',
          email: 'staff1@test.local',
          name: 'Staff One',
          role: 'STAFF',
          isActive: true,
          createdAt: '',
          updatedAt: '',
        },
      ],
    });

    vi.spyOn(eventsApi, 'listStaffUsers').mockResolvedValue([
      {
        id: 'st-1',
        email: 'staff1@test.local',
        name: 'Staff One',
        role: 'STAFF',
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'st-2',
        email: 'staff2@test.local',
        name: 'Staff Two',
        role: 'STAFF',
        isActive: true,
        createdAt: '',
        updatedAt: '',
      },
    ]);

    vi.spyOn(waitlistApi, 'listSessionWaitlist').mockResolvedValue([
      {
        id: 'wl-1',
        sessionId: 'sess-1',
        attendeeName: 'Wait Guest',
        attendeeEmail: 'waitguest@test.local',
        ticketTier: 'SESSION_WITH_QA',
        ticketPriceInr: 200,
        note: 'Early bird',
        status: 'WAITING',
        promotedRegistrationId: null,
        promotedAt: null,
        createdAt: '2026-09-01T09:00:00Z',
        updatedAt: '2026-09-01T09:00:00Z',
      },
    ]);

    const updateSessionSpy = vi
      .spyOn(eventsApi, 'updateSession')
      .mockResolvedValue({
        id: 'sess-1',
        eventId: 'ev-1',
        title: 'Architecture Workshop',
        startTime: '2026-09-01T10:00:00Z',
        durationMinutes: 60,
        location: 'Room 101',
        capacity: 25,
        reservationHoldMinutes: 45,
        effectiveReservationHoldMinutes: 45,
        occupiedSeats: 5,
        remainingSeats: 20,
        capacityAlert: null,
        createdAt: '',
        updatedAt: '',
      });

    render(
      <MemoryRouter initialEntries={['/sessions/sess-1']}>
        <Routes>
          <Route path="/sessions/:id" element={<SessionDetailPage />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Architecture Workshop')).toBeInTheDocument();
    });

    expect(screen.getByText('Staff One')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign Staff' })).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: /Staff Two/i })
    ).toBeInTheDocument();

    expect(screen.getByText('Rs. 100')).toBeInTheDocument();
    expect(screen.getByText('Rs. 200')).toBeInTheDocument();
    expect(screen.getByText('Rs. 300')).toBeInTheDocument();
    expect(screen.getByText('Waiting List (1)')).toBeInTheDocument();
    expect(screen.getByText('#1 Wait Guest')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Promote' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove from Waitlist' })
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Reservation hold minutes'), {
      target: { value: '45' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save Hold Window' }));
    await waitFor(() => {
      expect(updateSessionSpy).toHaveBeenCalledWith('sess-1', {
        reservationHoldMinutes: 45,
      });
    });
  });

  it('renders AssignedSessionsPage for Staff', async () => {
    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: {
        id: 'st-1',
        email: 'staff1@test.local',
        name: 'Staff One',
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

    vi.spyOn(eventsApi, 'listSessions').mockResolvedValue([
      {
        id: 'sess-1',
        eventId: 'ev-1',
        title: 'Door Check-In',
        startTime: '2026-09-01T10:00:00Z',
        durationMinutes: 90,
        location: 'Lobby',
        capacity: 50,
        occupiedSeats: 12,
        remainingSeats: 38,
        capacityAlert: null,
        createdAt: '',
        updatedAt: '',
        event: {
          id: 'ev-1',
          name: 'Spring Summit',
          timezone: 'UTC',
          startDate: '2026-09-01',
          endDate: '2026-09-02',
          venue: 'Hall A',
          isArchived: false,
        },
      },
    ]);

    render(
      <MemoryRouter>
        <AssignedSessionsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Door Check-In')).toBeInTheDocument();
    });
    expect(screen.getByText('My Assigned Sessions')).toBeInTheDocument();
    expect(screen.getByText('12 / 50 seats')).toBeInTheDocument();
  });

  it('passes event filter, pageSize, and shows total matching count on RegistrationsPage', async () => {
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
    vi.spyOn(eventsApi, 'listEvents').mockResolvedValue([
      {
        id: 'ev-1',
        name: 'Spring Summit',
        description: 'Desc',
        timezone: 'UTC',
        startDate: '2026-09-01',
        endDate: '2026-09-02',
        venue: 'Hall A',
        isArchived: false,
        archivedAt: null,
        createdAt: '',
        updatedAt: '',
      },
    ]);
    vi.spyOn(eventsApi, 'listSessions').mockResolvedValue([]);
    const listSpy = vi.spyOn(regApi, 'listRegistrations').mockResolvedValue({
      items: [],
      pagination: { page: 1, pageSize: 20, totalItems: 42, totalPages: 3 },
    });

    render(
      <MemoryRouter>
        <RegistrationsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(
        screen.getByText(/42 matching registrations/i)
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Filter by attendee email'), {
      target: { value: 'alice@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Filter by event'), {
      target: { value: 'ev-1' },
    });
    fireEvent.change(screen.getByLabelText('Page size'), {
      target: { value: '50' },
    });

    await waitFor(() => {
      expect(listSpy).toHaveBeenLastCalledWith(
        expect.objectContaining({
          email: 'alice@example.com',
          eventId: 'ev-1',
          pageSize: 50,
          page: 1,
        })
      );
    });
  });
});
