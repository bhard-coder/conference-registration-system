import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import {
  archiveEvent,
  assignStaffToSession,
  createSession,
  deleteSession,
  getEventById,
  getSessionById,
  listStaffUsers,
  restoreEvent,
  unassignStaffFromSession,
  updateEvent,
  updateSession,
} from '../api/events';
import { createRegistration } from '../api/registrations';
import { addToWaitlist } from '../api/waitlist';
import { CapacityMeter } from '../components/CapacityMeter';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { TimezoneSelect } from '../components/TimezoneSelect';
import { useAuth } from '../context/AuthContext';
import type { EventDetail, SessionItem, TicketTier, User } from '../types/domain';
import {
  formatCalendarDate,
  formatSessionTimeInZone,
  isoToZonedDateTimeInput,
  zonedDateTimeInputToIso,
} from '../utils/dateFormat';
import { SESSION_TICKETS } from '../utils/tickets';

interface SessionFormState {
  title: string;
  timezone: string;
  startTimeLocal: string;
  durationMinutes: string;
  location: string;
  capacity: string;
  reservationHoldMinutes: string;
}

const EMPTY_SESSION_FORM: SessionFormState = {
  title: '',
  timezone: 'UTC',
  startTimeLocal: '',
  durationMinutes: '60',
  location: '',
  capacity: '30',
  reservationHoldMinutes: '',
};

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isOrganizer } = useAuth();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const [editingEvent, setEditingEvent] = useState(false);
  const [eventForm, setEventForm] = useState({
    name: '',
    description: '',
    timezone: 'UTC',
    startDate: '',
    endDate: '',
    venue: '',
  });

  const [showCreateSession, setShowCreateSession] = useState(false);
  const [sessionForm, setSessionForm] = useState<SessionFormState>(EMPTY_SESSION_FORM);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editSessionForm, setEditSessionForm] =
    useState<SessionFormState>(EMPTY_SESSION_FORM);

  const [registerSessionId, setRegisterSessionId] = useState<string | null>(null);
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regTicketTier, setRegTicketTier] = useState<TicketTier>('SESSION_ONLY');
  const [waitlistSessionId, setWaitlistSessionId] = useState<string | null>(null);
  const [waitlistName, setWaitlistName] = useState('');
  const [waitlistEmail, setWaitlistEmail] = useState('');
  const [waitlistTicketTier, setWaitlistTicketTier] =
    useState<TicketTier>('SESSION_ONLY');
  const [waitlistNote, setWaitlistNote] = useState('');

  const [staffSessionId, setStaffSessionId] = useState<string | null>(null);
  const [assignedStaff, setAssignedStaff] = useState<User[]>([]);
  const [allStaff, setAllStaff] = useState<User[]>([]);
  const [selectedStaffId, setSelectedStaffId] = useState('');

  const [saving, setSaving] = useState(false);

  const fetchEvent = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const detail = await getEventById(id);
      setEvent(detail);
      setEventForm({
        name: detail.name,
        description: detail.description,
        timezone: detail.timezone,
        startDate: detail.startDate,
        endDate: detail.endDate,
        venue: detail.venue,
      });
      setSessionForm((prev) => ({
        ...prev,
        timezone: prev.startTimeLocal ? prev.timezone : detail.timezone,
      }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load event');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    fetchEvent();
  }, [fetchEvent]);

  async function handleSaveEvent(e: FormEvent) {
    e.preventDefault();
    if (!event) return;
    setActionError(null);
    setActionMessage(null);
    setSaving(true);
    try {
      await updateEvent(event.id, eventForm);
      setEditingEvent(false);
      await fetchEvent();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to update event');
    } finally {
      setSaving(false);
    }
  }

  async function handleArchiveToggle() {
    if (!event) return;
    setActionError(null);
    setActionMessage(null);
    try {
      if (event.isArchived) {
        await restoreEvent(event.id);
      } else {
        await archiveEvent(event.id);
      }
      await fetchEvent();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to update archive state');
    }
  }

  async function handleCreateSession(e: FormEvent) {
    e.preventDefault();
    if (!event) return;
    setActionError(null);
    setActionMessage(null);
    setSaving(true);
    try {
      const startTime = zonedDateTimeInputToIso(
        sessionForm.startTimeLocal,
        sessionForm.timezone || event.timezone
      );
      await createSession(event.id, {
        title: sessionForm.title,
        startTime,
        durationMinutes: Number(sessionForm.durationMinutes),
        location: sessionForm.location,
        capacity: Number(sessionForm.capacity),
        reservationHoldMinutes:
          sessionForm.reservationHoldMinutes.trim() !== ''
            ? Number(sessionForm.reservationHoldMinutes)
            : null,
      });
      setSessionForm({ ...EMPTY_SESSION_FORM, timezone: event.timezone });
      setShowCreateSession(false);
      await fetchEvent();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to create session'
      );
    } finally {
      setSaving(false);
    }
  }

  function startEditSession(session: SessionItem) {
    if (!event) return;
    setActionError(null);
    setActionMessage(null);
    setEditingSessionId(session.id);
    setEditSessionForm({
      title: session.title,
      timezone: event.timezone,
      startTimeLocal: isoToZonedDateTimeInput(session.startTime, event.timezone),
      durationMinutes: String(session.durationMinutes),
      location: session.location,
      capacity: String(session.capacity),
      reservationHoldMinutes:
        session.reservationHoldMinutes != null
          ? String(session.reservationHoldMinutes)
          : '',
    });
  }

  async function handleEditSession(e: FormEvent) {
    e.preventDefault();
    if (!event || !editingSessionId) return;
    setActionError(null);
    setActionMessage(null);
    setSaving(true);
    try {
      const startTime = zonedDateTimeInputToIso(
        editSessionForm.startTimeLocal,
        editSessionForm.timezone || event.timezone
      );
      await updateSession(editingSessionId, {
        title: editSessionForm.title,
        startTime,
        durationMinutes: Number(editSessionForm.durationMinutes),
        location: editSessionForm.location,
        capacity: Number(editSessionForm.capacity),
        reservationHoldMinutes:
          editSessionForm.reservationHoldMinutes.trim() !== ''
            ? Number(editSessionForm.reservationHoldMinutes)
            : null,
      });
      setEditingSessionId(null);
      await fetchEvent();
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Failed to update session'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSession(sessionId: string) {
    setActionError(null);
    setActionMessage(null);
    try {
      await deleteSession(sessionId);
      await fetchEvent();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to delete session');
    }
  }

  async function handleRegisterSubmit(e: FormEvent, sessionId: string) {
    e.preventDefault();
    setActionError(null);
    setActionMessage(null);
    setSaving(true);
    try {
      await createRegistration(sessionId, {
        attendeeName: regName,
        attendeeEmail: regEmail,
        ticketTier: regTicketTier,
      });
      setRegName('');
      setRegEmail('');
      setRegTicketTier('SESSION_ONLY');
      setRegisterSessionId(null);
      setActionMessage('Attendee registered as Reserved.');
      window.dispatchEvent(new Event('alerts-updated'));
      await fetchEvent();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to register attendee'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleWaitlistSubmit(e: FormEvent, sessionId: string) {
    e.preventDefault();
    setActionError(null);
    setActionMessage(null);
    setSaving(true);
    try {
      await addToWaitlist(sessionId, {
        attendeeName: waitlistName,
        attendeeEmail: waitlistEmail,
        ticketTier: waitlistTicketTier,
        note: waitlistNote.trim() || undefined,
      });
      setWaitlistName('');
      setWaitlistEmail('');
      setWaitlistTicketTier('SESSION_ONLY');
      setWaitlistNote('');
      setWaitlistSessionId(null);
      setActionMessage('Attendee added to the session waiting list.');
      await fetchEvent();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to add attendee to waiting list'
      );
    } finally {
      setSaving(false);
    }
  }

  async function openStaffPanel(sessionId: string) {
    setActionError(null);
    setActionMessage(null);
    if (staffSessionId === sessionId) {
      setStaffSessionId(null);
      return;
    }
    try {
      const [detail, staffList] = await Promise.all([
        getSessionById(sessionId),
        listStaffUsers(),
      ]);
      setAssignedStaff(detail.assignedStaff);
      setAllStaff(staffList);
      setSelectedStaffId(staffList[0]?.id ?? '');
      setStaffSessionId(sessionId);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to load staff assignments'
      );
    }
  }

  async function handleAssignStaff(sessionId: string) {
    if (!selectedStaffId) return;
    setActionError(null);
    try {
      await assignStaffToSession(sessionId, selectedStaffId);
      const detail = await getSessionById(sessionId);
      setAssignedStaff(detail.assignedStaff);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to assign staff');
    }
  }

  async function handleUnassignStaff(sessionId: string, userId: string) {
    setActionError(null);
    try {
      await unassignStaffFromSession(sessionId, userId);
      const detail = await getSessionById(sessionId);
      setAssignedStaff(detail.assignedStaff);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to remove staff');
    }
  }

  if (loading) {
    return <LoadingState message="Loading event details..." />;
  }

  if (error || !event) {
    return <ErrorState message={error ?? 'Event not found'} onRetry={fetchEvent} />;
  }

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <Link to="/events" className="muted">
            Back to Events
          </Link>
          <h1>
            {event.name}
            {event.isArchived && <span className="archived-tag">Archived</span>}
          </h1>
          <p className="muted">
            {event.venue} · {formatCalendarDate(event.startDate)} to{' '}
            {formatCalendarDate(event.endDate)} ({event.timezone})
          </p>
        </div>

        {isOrganizer && (
          <div className="header-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setEditingEvent((prev) => !prev)}
            >
              {editingEvent ? 'Close Edit' : 'Edit Event'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleArchiveToggle}
            >
              {event.isArchived ? 'Restore' : 'Archive'}
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setActionError(null);
                setSessionForm((prev) => ({ ...prev, timezone: event.timezone }));
                setShowCreateSession((prev) => !prev);
              }}
            >
              {showCreateSession ? 'Cancel' : 'Add Session'}
            </button>
          </div>
        )}
      </div>

      <p>{event.description}</p>

      {actionError && (
        <div className="inline-error" role="alert">
          {actionError}
        </div>
      )}
      {actionMessage && (
        <div className="inline-success" role="status">
          {actionMessage}
        </div>
      )}

      {isOrganizer && editingEvent && (
        <form className="card form-grid" onSubmit={handleSaveEvent}>
          <h2>Edit Event</h2>
          <label className="field">
            <span>Name</span>
            <input
              required
              value={eventForm.name}
              onChange={(e) => setEventForm({ ...eventForm, name: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Venue</span>
            <input
              required
              value={eventForm.venue}
              onChange={(e) => setEventForm({ ...eventForm, venue: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Country / Timezone</span>
            <TimezoneSelect
              ariaLabel="Edit event timezone"
              value={eventForm.timezone}
              onChange={(timezone) => setEventForm({ ...eventForm, timezone })}
            />
          </label>
          <label className="field">
            <span>Start Date</span>
            <input
              type="date"
              required
              value={eventForm.startDate}
              onChange={(e) => setEventForm({ ...eventForm, startDate: e.target.value })}
            />
          </label>
          <label className="field">
            <span>End Date</span>
            <input
              type="date"
              required
              value={eventForm.endDate}
              onChange={(e) => setEventForm({ ...eventForm, endDate: e.target.value })}
            />
          </label>
          <label className="field field-full">
            <span>Description</span>
            <textarea
              required
              rows={3}
              value={eventForm.description}
              onChange={(e) =>
                setEventForm({ ...eventForm, description: e.target.value })
              }
            />
          </label>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Event'}
            </button>
          </div>
        </form>
      )}

      {isOrganizer && showCreateSession && (
        <form className="card form-grid" onSubmit={handleCreateSession}>
          <h2>Create Session</h2>
          <label className="field">
            <span>Title</span>
            <input
              required
              value={sessionForm.title}
              onChange={(e) => setSessionForm({ ...sessionForm, title: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Country / Timezone</span>
            <TimezoneSelect
              ariaLabel="Create session timezone"
              value={sessionForm.timezone}
              onChange={(timezone) => setSessionForm({ ...sessionForm, timezone })}
            />
          </label>
          <label className="field">
            <span>Start Time ({sessionForm.timezone})</span>
            <input
              type="datetime-local"
              required
              value={sessionForm.startTimeLocal}
              onChange={(e) =>
                setSessionForm({ ...sessionForm, startTimeLocal: e.target.value })
              }
            />
          </label>
          <label className="field">
            <span>Duration (minutes)</span>
            <input
              type="number"
              min={1}
              max={1440}
              required
              value={sessionForm.durationMinutes}
              onChange={(e) =>
                setSessionForm({ ...sessionForm, durationMinutes: e.target.value })
              }
            />
          </label>
          <label className="field">
            <span>Location</span>
            <input
              required
              value={sessionForm.location}
              onChange={(e) =>
                setSessionForm({ ...sessionForm, location: e.target.value })
              }
            />
          </label>
          <label className="field">
            <span>Capacity</span>
            <input
              type="number"
              min={1}
              required
              value={sessionForm.capacity}
              onChange={(e) =>
                setSessionForm({ ...sessionForm, capacity: e.target.value })
              }
            />
          </label>
          <label className="field">
            <span>Reservation Hold (minutes, optional)</span>
            <input
              type="number"
              min={1}
              max={10080}
              placeholder="Default (30 min)"
              value={sessionForm.reservationHoldMinutes}
              onChange={(e) =>
                setSessionForm({
                  ...sessionForm,
                  reservationHoldMinutes: e.target.value,
                })
              }
            />
          </label>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Creating...' : 'Create Session'}
            </button>
          </div>
        </form>
      )}

      {isOrganizer && editingSessionId && (
        <form className="card form-grid" onSubmit={handleEditSession}>
          <h2>Edit Session</h2>
          <label className="field">
            <span>Title</span>
            <input
              required
              value={editSessionForm.title}
              onChange={(e) =>
                setEditSessionForm({ ...editSessionForm, title: e.target.value })
              }
            />
          </label>
          <label className="field">
            <span>Country / Timezone</span>
            <TimezoneSelect
              ariaLabel="Edit session timezone"
              value={editSessionForm.timezone}
              onChange={(timezone) =>
                setEditSessionForm({ ...editSessionForm, timezone })
              }
            />
          </label>
          <label className="field">
            <span>Start Time ({editSessionForm.timezone})</span>
            <input
              type="datetime-local"
              required
              value={editSessionForm.startTimeLocal}
              onChange={(e) =>
                setEditSessionForm({ ...editSessionForm, startTimeLocal: e.target.value })
              }
            />
          </label>
          <label className="field">
            <span>Duration (minutes)</span>
            <input
              type="number"
              min={1}
              max={1440}
              required
              value={editSessionForm.durationMinutes}
              onChange={(e) =>
                setEditSessionForm({
                  ...editSessionForm,
                  durationMinutes: e.target.value,
                })
              }
            />
          </label>
          <label className="field">
            <span>Location</span>
            <input
              required
              value={editSessionForm.location}
              onChange={(e) =>
                setEditSessionForm({ ...editSessionForm, location: e.target.value })
              }
            />
          </label>
          <label className="field">
            <span>Capacity</span>
            <input
              type="number"
              min={1}
              required
              value={editSessionForm.capacity}
              onChange={(e) =>
                setEditSessionForm({ ...editSessionForm, capacity: e.target.value })
              }
            />
          </label>
          <label className="field">
            <span>Reservation Hold (minutes, optional)</span>
            <input
              type="number"
              min={1}
              max={10080}
              placeholder="Default (30 min)"
              value={editSessionForm.reservationHoldMinutes}
              onChange={(e) =>
                setEditSessionForm({
                  ...editSessionForm,
                  reservationHoldMinutes: e.target.value,
                })
              }
            />
          </label>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setEditingSessionId(null)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Session'}
            </button>
          </div>
        </form>
      )}

      <section>
        <h2>Sessions</h2>
        {event.sessions.length === 0 ? (
          <EmptyState
            title="No sessions scheduled"
            description={
              isOrganizer
                ? 'Add a session inside this event date range.'
                : 'No sessions are assigned to you in this event.'
            }
          />
        ) : (
          <div className="card-list">
            {event.sessions.map((session) => (
              <article key={session.id} className="card session-card">
                <div className="event-card-main">
                  <div className="session-info">
                    <h3>
                      <Link to={`/sessions/${session.id}`}>{session.title}</Link>
                    </h3>
                    <p className="muted">
                      {formatSessionTimeInZone(session.startTime, event.timezone)} ·{' '}
                      {session.durationMinutes} min · {session.location} · Hold:{' '}
                      {session.effectiveReservationHoldMinutes ??
                        session.reservationHoldMinutes ??
                        30}{' '}
                      min
                      {(session.waitlistCount ?? 0) > 0
                        ? ` · Waitlist: ${session.waitlistCount}`
                        : ''}
                    </p>
                    <CapacityMeter
                      occupied={session.occupiedSeats}
                      capacity={session.capacity}
                    />
                  </div>
                  <div className="card-actions">
                    <Link className="btn btn-secondary" to={`/sessions/${session.id}`}>
                      Details
                    </Link>
                    {!event.isArchived &&
                      (session.remainingSeats === 0 ? (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => {
                            setActionError(null);
                            setRegisterSessionId(null);
                            setWaitlistSessionId(
                              waitlistSessionId === session.id ? null : session.id
                            );
                          }}
                        >
                          {waitlistSessionId === session.id ? 'Close' : 'Add to Waitlist'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => {
                            setActionError(null);
                            setWaitlistSessionId(null);
                            setRegisterSessionId(
                              registerSessionId === session.id ? null : session.id
                            );
                          }}
                        >
                          {registerSessionId === session.id ? 'Close' : 'Register'}
                        </button>
                      ))}
                    {isOrganizer && (
                      <>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => openStaffPanel(session.id)}
                        >
                          Staff
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => startEditSession(session)}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => handleDeleteSession(session.id)}
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {registerSessionId === session.id && (
                  <form
                    className="subpanel form-grid"
                    onSubmit={(e) => handleRegisterSubmit(e, session.id)}
                  >
                    <label className="field">
                      <span>Attendee Name</span>
                      <input
                        required
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>Attendee Email</span>
                      <input
                        type="email"
                        required
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>Ticket Tier</span>
                      <select
                        aria-label="Ticket tier"
                        value={regTicketTier}
                        onChange={(e) => setRegTicketTier(e.target.value as TicketTier)}
                      >
                        {SESSION_TICKETS.map((ticket) => (
                          <option key={ticket.tier} value={ticket.tier}>
                            Rs. {ticket.priceInr} — {ticket.label} ({ticket.description})
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="form-actions">
                      <button type="submit" className="btn btn-primary" disabled={saving}>
                        {saving ? 'Booking...' : 'Reserve Seat'}
                      </button>
                    </div>
                  </form>
                )}

                {waitlistSessionId === session.id && (
                  <form
                    className="subpanel form-grid"
                    onSubmit={(e) => handleWaitlistSubmit(e, session.id)}
                  >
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
                        value={waitlistTicketTier}
                        onChange={(e) =>
                          setWaitlistTicketTier(e.target.value as TicketTier)
                        }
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

                {isOrganizer && staffSessionId === session.id && (
                  <div className="subpanel">
                    <h4>Assigned Check-in Staff</h4>
                    {assignedStaff.length === 0 ? (
                      <p className="muted">No staff assigned yet.</p>
                    ) : (
                      <ul className="staff-list">
                        {assignedStaff.map((staff) => (
                          <li key={staff.id} className="staff-row">
                            <span>
                              {staff.name} ({staff.email})
                            </span>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              onClick={() => handleUnassignStaff(session.id, staff.id)}
                            >
                              Remove
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    {allStaff.length > 0 && (
                      <div className="header-actions">
                        <select
                          value={selectedStaffId}
                          onChange={(e) => setSelectedStaffId(e.target.value)}
                        >
                          {allStaff.map((staff) => (
                            <option key={staff.id} value={staff.id}>
                              {staff.name} ({staff.email})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          onClick={() => handleAssignStaff(session.id)}
                        >
                          Assign Staff
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
