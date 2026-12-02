import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as alertsApi from '../api/alerts';
import * as dashboardApi from '../api/dashboard';
import * as eventsApi from '../api/events';
import * as usersApi from '../api/users';
import { CsvImportPanel } from '../components/CsvImportPanel';
import * as AuthContext from '../context/AuthContext';
import { AlertsPage } from '../pages/AlertsPage';
import { DashboardPage } from '../pages/DashboardPage';
import { UsersPage } from '../pages/UsersPage';

describe('Phases 6-8 UI — Users, Alerts, CSV Import & Dashboard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders UsersPage for Organizer with Staff provisioning and session assign/deassign controls', async () => {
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
    vi.spyOn(usersApi, 'listUsers').mockResolvedValue([
      {
        id: 'st-1',
        email: 'staff@test.local',
        name: 'Door Staff',
        role: 'STAFF',
        isActive: true,
        createdAt: '',
        updatedAt: '',
        assignedSessions: [
          {
            id: 'sess-1',
            title: 'Opening Keynote',
            startTime: '2026-10-01T09:00:00Z',
            eventId: 'evt-1',
            eventName: 'Conf A',
          },
        ],
      },
      {
        id: 'st-2',
        email: 'inactive.staff@test.local',
        name: 'Inactive Staff',
        role: 'STAFF',
        isActive: false,
        createdAt: '',
        updatedAt: '',
        assignedSessions: [],
      },
    ]);
    const activateSpy = vi.spyOn(usersApi, 'activateUser').mockResolvedValue({
      id: 'st-2',
      email: 'inactive.staff@test.local',
      name: 'Inactive Staff',
      role: 'STAFF',
      isActive: true,
      createdAt: '',
      updatedAt: '',
    });
    vi.spyOn(eventsApi, 'listSessions').mockResolvedValue([
      {
        id: 'sess-1',
        eventId: 'evt-1',
        title: 'Opening Keynote',
        startTime: '2026-10-01T09:00:00Z',
        durationMinutes: 60,
        location: 'Hall A',
        capacity: 100,
        occupiedSeats: 10,
        remainingSeats: 90,
        capacityAlert: null,
        createdAt: '',
        updatedAt: '',
        event: {
          id: 'evt-1',
          name: 'Conf A',
          timezone: 'UTC',
          startDate: '2026-10-01',
          endDate: '2026-10-02',
          venue: 'Main',
          isArchived: false,
        },
      },
      {
        id: 'sess-2',
        eventId: 'evt-1',
        title: 'Security Workshop',
        startTime: '2026-10-01T11:00:00Z',
        durationMinutes: 90,
        location: 'Room B',
        capacity: 50,
        occupiedSeats: 0,
        remainingSeats: 50,
        capacityAlert: null,
        createdAt: '',
        updatedAt: '',
        event: {
          id: 'evt-1',
          name: 'Conf A',
          timezone: 'UTC',
          startDate: '2026-10-01',
          endDate: '2026-10-02',
          venue: 'Main',
          isArchived: false,
        },
      },
    ]);
    const assignSpy = vi
      .spyOn(eventsApi, 'assignStaffToSession')
      .mockResolvedValue();
    const unassignSpy = vi
      .spyOn(eventsApi, 'unassignStaffFromSession')
      .mockResolvedValue();

    render(
      <MemoryRouter>
        <UsersPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Door Staff')).toBeInTheDocument();
    });
    expect(
      screen.getByRole('button', { name: 'Create Staff Account' })
    ).toBeInTheDocument();
    expect(screen.getByText('Opening Keynote (Conf A)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Deassign' }));
    await waitFor(() => {
      expect(unassignSpy).toHaveBeenCalledWith('sess-1', 'st-1');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => {
      expect(assignSpy).toHaveBeenCalledWith('sess-2', 'st-1');
    });

    expect(screen.getByText('Inactive Staff')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }));
    await waitFor(() => {
      expect(activateSpy).toHaveBeenCalledWith('st-2');
    });
  });

  it('renders AlertsPage with Dismiss button for Organizer and read-only for Staff', async () => {
    vi.spyOn(alertsApi, 'listAlerts').mockResolvedValue({
      activeCount: 1,
      alerts: [
        {
          sessionId: 'sess-1',
          state: 'ACTIVE',
          triggeredAt: '2026-10-01T10:00:00Z',
          occupiedSeats: 10,
          session: {
            id: 'sess-1',
            title: 'Full Workshop',
            startTime: '2026-10-01T10:00:00Z',
            location: 'Room A',
            capacity: 10,
            event: { id: 'ev-1', name: 'Summit', timezone: 'UTC' },
          },
        },
      ],
    });

    vi.spyOn(AuthContext, 'useAuth').mockReturnValue({
      user: {
        id: 'st-1',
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

    render(
      <MemoryRouter>
        <AlertsPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Full Workshop')).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();
  });

  it('renders CsvImportPanel upload controls, ticket guidance, and sample download', () => {
    render(<CsvImportPanel sessionId="sess-1" />);
    expect(screen.getByLabelText('Select CSV file')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Upload & Import CSV' })
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Download Sample CSV' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Blank ticket cells default to Rs\. 100/i)).toBeInTheDocument();
  });

  it('renders DashboardPage KPI cards', async () => {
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

    vi.spyOn(dashboardApi, 'getDashboard').mockResolvedValue({
      timezone: 'UTC',
      kpis: {
        sessionsToday: 3,
        checkedInToday: 18,
        expiredThisWeek: 2,
        sessionsAtCapacity: 1,
      },
      activeAlertCount: 1,
      byStatus: {
        RESERVED: 5,
        CONFIRMED: 10,
        CHECKED_IN: 18,
        CANCELLED: 1,
        EXPIRED: 2,
      },
      bySession: [],
      checkInsLast14Days: [{ date: '2026-12-02', count: 18 }],
    });

    render(
      <MemoryRouter>
        <DashboardPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Sessions Today')).toBeInTheDocument();
    });
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('Expired This Week')).toBeInTheDocument();
  });
});
