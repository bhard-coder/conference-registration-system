import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import {
  archiveEvent,
  createSession,
  deleteSession,
  getEventById,
  restoreEvent,
  updateEvent,
  updateSession,
} from '../api/events';
import { CapacityMeter } from '../components/CapacityMeter';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { useAuth } from '../context/AuthContext';
import type { EventDetail, SessionItem } from '../types/domain';
import {
  formatSessionTimeInZone,
  isoToZonedDateTimeInput,
  zonedDateTimeInputToIso,
} from '../utils/dateFormat';

interface SessionFormState {
  title: string;
  startTimeLocal: string;
  durationMinutes: string;
  location: string;
  capacity: string;
}

const EMPTY_SESSION_FORM: SessionFormState = {
  title: '',
  startTimeLocal: '',
  durationMinutes: '60',
  location: '',
  capacity: '30',
};

export function EventDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { isOrganizer } = useAuth();
  const [event, setEvent] = useState<EventDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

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
    setSaving(true);
    try {
      const startTime = zonedDateTimeInputToIso(
        sessionForm.startTimeLocal,
        event.timezone
      );
      await createSession(event.id, {
        title: sessionForm.title,
        startTime,
        durationMinutes: Number(sessionForm.durationMinutes),
        location: sessionForm.location,
        capacity: Number(sessionForm.capacity),
      });
      setSessionForm(EMPTY_SESSION_FORM);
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
    setEditingSessionId(session.id);
    setEditSessionForm({
      title: session.title,
      startTimeLocal: isoToZonedDateTimeInput(session.startTime, event.timezone),
      durationMinutes: String(session.durationMinutes),
      location: session.location,
      capacity: String(session.capacity),
    });
  }

  async function handleEditSession(e: FormEvent) {
    e.preventDefault();
    if (!event || !editingSessionId) return;
    setActionError(null);
    setSaving(true);
    try {
      const startTime = zonedDateTimeInputToIso(
        editSessionForm.startTimeLocal,
        event.timezone
      );
      await updateSession(editingSessionId, {
        title: editSessionForm.title,
        startTime,
        durationMinutes: Number(editSessionForm.durationMinutes),
        location: editSessionForm.location,
        capacity: Number(editSessionForm.capacity),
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
    try {
      await deleteSession(sessionId);
      await fetchEvent();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to delete session');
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
            {event.venue} · {event.startDate} to {event.endDate} ({event.timezone})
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
            <span>Timezone (IANA)</span>
            <input
              required
              value={eventForm.timezone}
              onChange={(e) => setEventForm({ ...eventForm, timezone: e.target.value })}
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
          <h2>Create Session (times in {event.timezone})</h2>
          <label className="field">
            <span>Title</span>
            <input
              required
              value={sessionForm.title}
              onChange={(e) => setSessionForm({ ...sessionForm, title: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Start Time ({event.timezone})</span>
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
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Creating...' : 'Create Session'}
            </button>
          </div>
        </form>
      )}

      {isOrganizer && editingSessionId && (
        <form className="card form-grid" onSubmit={handleEditSession}>
          <h2>Edit Session (times in {event.timezone})</h2>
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
            <span>Start Time ({event.timezone})</span>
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
                    <h3>{session.title}</h3>
                    <p className="muted">
                      {formatSessionTimeInZone(session.startTime, event.timezone)} ·{' '}
                      {session.durationMinutes} min · {session.location}
                    </p>
                    <CapacityMeter
                      occupied={session.occupiedSeats}
                      capacity={session.capacity}
                    />
                  </div>
                  {isOrganizer && (
                    <div className="card-actions">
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
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
