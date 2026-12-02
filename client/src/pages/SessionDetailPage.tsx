import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import {
  assignStaffToSession,
  getSessionById,
  listStaffUsers,
  unassignStaffFromSession,
  updateSession,
} from '../api/events';
import { exportSessionCsv } from '../api/registrations';
import {
  addToWaitlist,
  listSessionWaitlist,
  promoteWaitlistEntry,
  removeWaitlistEntry,
} from '../api/waitlist';
import { CapacityMeter } from '../components/CapacityMeter';
import { CsvImportPanel } from '../components/CsvImportPanel';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { useAuth } from '../context/AuthContext';
import type {
  SessionDetail,
  TicketTier,
  User,
  WaitlistEntry,
} from '../types/domain';
import { formatSessionTimeInZone } from '../utils/dateFormat';
import { SESSION_TICKETS, formatTicketLabel } from '../utils/tickets';

export function SessionDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isOrganizer } = useAuth();

  const [session, setSession] = useState<SessionDetail | null>(null);
  const [waitlist, setWaitlist] = useState<WaitlistEntry[]>([]);
  const [waitlistName, setWaitlistName] = useState('');
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistTier, setWaitlistTier] = useState<TicketTier>('SESSION_ONLY');
  const [waitlistNote, setWaitlistNote] = useState('');
  const [staffPool, setStaffPool] = useState<User[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [holdMinutesInput, setHoldMinutesInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadSession = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const [detail, waitlistEntries] = await Promise.all([
        getSessionById(id),
        listSessionWaitlist(id).catch(() => [] as WaitlistEntry[]),
      ]);
      setSession(detail);
      setWaitlist(waitlistEntries);
      setHoldMinutesInput(
        detail.reservationHoldMinutes != null ? String(detail.reservationHoldMinutes) : ''
      );
      if (isOrganizer) {
        const staffUsers = await listStaffUsers();
        setStaffPool(staffUsers);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load session details');
    } finally {
      setLoading(false);
    }
  }, [id, isOrganizer]);

  useEffect(() => {
    loadSession();
  }, [loadSession]);

  const assignedIds = new Set((session?.assignedStaff ?? []).map((u) => u.id));
  const unassignedStaff = staffPool.filter((u) => !assignedIds.has(u.id));

  useEffect(() => {
    if (unassignedStaff.length === 0) {
      setSelectedStaffId('');
    } else if (!unassignedStaff.some((u) => u.id === selectedStaffId)) {
      setSelectedStaffId(unassignedStaff[0].id);
    }
  }, [selectedStaffId, unassignedStaff]);

  async function handleAssign(e: FormEvent) {
    e.preventDefault();
    if (!session || !selectedStaffId) return;
    setActionError(null);
    setSaving(true);
    try {
      await assignStaffToSession(session.id, selectedStaffId);
      await loadSession();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to assign staff');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemove(userId: string) {
    if (!session) return;
    setActionError(null);
    setSaving(true);
    try {
      await unassignStaffFromSession(session.id, userId);
      await loadSession();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to remove staff');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveHoldWindow(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setActionError(null);
    setSaving(true);
    try {
      const trimmed = holdMinutesInput.trim();
      await updateSession(session.id, {
        reservationHoldMinutes: trimmed !== '' ? Number(trimmed) : null,
      });
      await loadSession();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to update reservation hold window'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleAddWaitlist(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setActionError(null);
    setSaving(true);
    try {
      await addToWaitlist(session.id, {
        attendeeName: waitlistName,
        attendeeEmail: waitlistEmail,
        ticketTier: waitlistTier,
        note: waitlistNote.trim() || undefined,
      });
      setWaitlistName('');
      setWaitlistEmail('');
      setWaitlistTier('SESSION_ONLY');
      setWaitlistNote('');
      await loadSession();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to add attendee to waiting list'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handlePromoteWaitlist(entryId: string) {
    setActionError(null);
    setSaving(true);
    try {
      await promoteWaitlistEntry(entryId);
      window.dispatchEvent(new Event('alerts-updated'));
      await loadSession();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to promote waitlist entry'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveWaitlist(entryId: string) {
    setActionError(null);
    setSaving(true);
    try {
      await removeWaitlistEntry(entryId);
      await loadSession();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to remove waitlist entry'
      );
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <LoadingState message="Loading session details..." />;
  }

  if (error || !session) {
    return <ErrorState message={error ?? 'Session not found'} onRetry={loadSession} />;
  }

  const effectiveHoldMinutes =
    session.effectiveReservationHoldMinutes ?? session.reservationHoldMinutes ?? 30;

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <Link to={`/events/${session.event.id}`} className="muted">
            Back to {session.event.name}
          </Link>
          <h1>{session.title}</h1>
          <p className="muted">
            {formatSessionTimeInZone(session.startTime, session.event.timezone)} ·{' '}
            {session.durationMinutes} min · {session.location} ({session.event.venue}) · Hold:{' '}
            {effectiveHoldMinutes} min
          </p>
        </div>
        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={async () => {
              if (!session) return;
              setActionError(null);
              try {
                await exportSessionCsv(session.id);
              } catch (err) {
                setActionError(
                  err instanceof ApiError ? err.message : 'Failed to export CSV'
                );
              }
            }}
          >
            Export Check-in CSV
          </button>
          <Link
            to={`/registrations?sessionId=${session.id}`}
            className="btn btn-primary"
          >
            View Session Registrations
          </Link>
        </div>
      </div>

      <div className="card">
        <h2>Capacity</h2>
        <CapacityMeter occupied={session.occupiedSeats} capacity={session.capacity} />
        <p className="muted">
          Remaining seats: {session.remainingSeats} · Reservation hold window:{' '}
          {effectiveHoldMinutes} min{' '}
          {session.reservationHoldMinutes == null ? '(default)' : '(custom)'}
        </p>
        {isOrganizer && (
          <div className="subpanel">
            <h3>Reservation Hold Window</h3>
            <form className="header-actions" onSubmit={handleSaveHoldWindow}>
              <input
                aria-label="Reservation hold minutes"
                type="number"
                min={1}
                max={10080}
                placeholder="Default (30 min)"
                value={holdMinutesInput}
                onChange={(e) => setHoldMinutesInput(e.target.value)}
              />
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Hold Window'}
              </button>
            </form>
          </div>
        )}
      </div>

      <section className="card">
        <h2>Session Tickets</h2>
        <div className="ticket-grid">
          {SESSION_TICKETS.map((ticket) => (
            <div key={ticket.tier} className="ticket-card">
              <span className="ticket-price">Rs. {ticket.priceInr}</span>
              <strong>{ticket.label}</strong>
              <span className="muted">{ticket.description}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2>Waiting List ({waitlist.length})</h2>
        {waitlist.length === 0 ? (
          <EmptyState
            title="Waiting list is empty"
            description={
              session.remainingSeats === 0
                ? 'Session is full. Add attendees below to join the FIFO waiting list.'
                : 'Waitlist entries appear here when the session reaches full capacity.'
            }
          />
        ) : (
          <ul className="staff-list">
            {waitlist.map((entry, idx) => (
              <li key={entry.id} className="staff-row">
                <div>
                  <strong>
                    #{idx + 1} {entry.attendeeName}
                  </strong>{' '}
                  <span className="muted">({entry.attendeeEmail})</span>{' '}
                  <span className="ticket-badge">
                    {formatTicketLabel(entry.ticketTier, entry.ticketPriceInr)}
                  </span>
                  <div className="muted">
                    Joined:{' '}
                    {formatSessionTimeInZone(entry.createdAt, session.event.timezone)}
                    {entry.note ? ` · ${entry.note}` : ''}
                  </div>
                </div>
                <div className="card-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={saving || session.remainingSeats === 0}
                    onClick={() => handlePromoteWaitlist(entry.id)}
                  >
                    Promote
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={saving}
                    onClick={() => handleRemoveWaitlist(entry.id)}
                  >
                    Remove from Waitlist
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {!session.event.isArchived && session.remainingSeats === 0 && (
          <form className="subpanel form-grid" onSubmit={handleAddWaitlist}>
            <h3>Add Attendee to Waiting List</h3>
            <label className="field">
              <span>Attendee Name</span>
              <input
                required
                value={waitlistName}
                onChange={(e) => setWaitlistName(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Attendee Email</span>
              <input
                type="email"
                required
                value={waitlistEmail}
                onChange={(e) => setWaitlistEmail(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Ticket Tier</span>
              <select
                aria-label="Waitlist ticket tier"
                value={waitlistTier}
                onChange={(e) => setWaitlistTier(e.target.value as TicketTier)}
              >
                {SESSION_TICKETS.map((ticket) => (
                  <option key={ticket.tier} value={ticket.tier}>
                    Rs. {ticket.priceInr} — {ticket.label} ({ticket.description})
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Note (optional)</span>
              <input
                value={waitlistNote}
                onChange={(e) => setWaitlistNote(e.target.value)}
              />
            </label>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Adding...' : 'Join Waitlist'}
              </button>
            </div>
          </form>
        )}
      </section>

      {actionError && (
        <div className="inline-error" role="alert">
          {actionError}
        </div>
      )}

      <section className="card">
        <h2>Assigned Check-in Staff</h2>
        {session.assignedStaff.length === 0 ? (
          <EmptyState
            title="No staff assigned"
            description={
              isOrganizer
                ? 'Assign check-in staff members to allow them to manage registrations for this session.'
                : 'No check-in staff are listed for this session.'
            }
          />
        ) : (
          <ul className="staff-list">
            {session.assignedStaff.map((staff) => (
              <li key={staff.id} className="staff-row">
                <span>
                  {staff.name} <span className="muted">({staff.email})</span>
                </span>
                {isOrganizer && (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={saving}
                    onClick={() => handleRemove(staff.id)}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}

        {isOrganizer && (
          <div className="subpanel">
            <h3>Assign Staff Member</h3>
            {unassignedStaff.length === 0 ? (
              <p className="muted">
                {staffPool.length === 0
                  ? 'No active check-in staff accounts exist.'
                  : 'All active check-in staff members are already assigned to this session.'}
              </p>
            ) : (
              <form className="header-actions" onSubmit={handleAssign}>
                <select
                  aria-label="Select staff member"
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                >
                  {unassignedStaff.map((staff) => (
                    <option key={staff.id} value={staff.id}>
                      {staff.name} ({staff.email})
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={saving || !selectedStaffId}
                >
                  {saving ? 'Assigning...' : 'Assign Staff'}
                </button>
              </form>
            )}
          </div>
        )}
      </section>

      {isOrganizer && !session.event.isArchived && (
        <CsvImportPanel sessionId={session.id} onImported={loadSession} />
      )}
    </div>
  );
}
