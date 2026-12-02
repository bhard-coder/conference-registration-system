import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/client';
import {
  archiveEvent,
  createEvent,
  listEvents,
  restoreEvent,
  updateEvent,
} from '../api/events';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { TimezoneSelect, getDefaultTimezone } from '../components/TimezoneSelect';
import { useAuth } from '../context/AuthContext';
import type { CreateEventInput, EventItem } from '../types/domain';
import { formatCalendarDate } from '../utils/dateFormat';

function createEmptyForm(): CreateEventInput {
  return {
    name: '',
    description: '',
    timezone: getDefaultTimezone(),
    startDate: '',
    endDate: '',
    venue: '',
  };
}

export function EventsPage() {
  const { isOrganizer } = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [viewMode, setViewMode] = useState<'active' | 'archived'>('active');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createForm, setCreateForm] = useState<CreateEventInput>(createEmptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<CreateEventInput>(createEmptyForm);
  const [saving, setSaving] = useState(false);

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items =
        isOrganizer && viewMode === 'archived'
          ? await listEvents({ archivedOnly: true })
          : await listEvents();
      setEvents(items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }, [isOrganizer, viewMode]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setSaving(true);
    try {
      await createEvent(createForm);
      setCreateForm(createEmptyForm());
      setShowCreateForm(false);
      if (viewMode === 'archived') {
        setViewMode('active');
      } else {
        await fetchEvents();
      }
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to create event');
    } finally {
      setSaving(false);
    }
  }

  function startEdit(ev: EventItem) {
    setActionError(null);
    setEditingId(ev.id);
    setEditForm({
      name: ev.name,
      description: ev.description,
      timezone: ev.timezone,
      startDate: ev.startDate,
      endDate: ev.endDate,
      venue: ev.venue,
    });
  }

  async function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (!editingId) return;
    setActionError(null);
    setSaving(true);
    try {
      await updateEvent(editingId, editForm);
      setEditingId(null);
      await fetchEvents();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to update event');
    } finally {
      setSaving(false);
    }
  }

  async function handleArchiveToggle(ev: EventItem) {
    setActionError(null);
    try {
      if (ev.isArchived) {
        await restoreEvent(ev.id);
      } else {
        await archiveEvent(ev.id);
      }
      await fetchEvents();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to update archive state');
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>
          {isOrganizer
            ? viewMode === 'archived'
              ? 'Archived Events'
              : 'Events'
            : 'Assigned Events'}
        </h1>
        {isOrganizer && (
          <div className="header-actions">
            <div className="role-toggle" role="group" aria-label="Event list filter">
              <button
                type="button"
                className={`btn ${viewMode === 'active' ? 'btn-primary' : 'btn-secondary'}`}
                aria-pressed={viewMode === 'active'}
                onClick={() => setViewMode('active')}
              >
                Active
              </button>
              <button
                type="button"
                className={`btn ${viewMode === 'archived' ? 'btn-primary' : 'btn-secondary'}`}
                aria-pressed={viewMode === 'archived'}
                onClick={() => setViewMode('archived')}
              >
                Archived
              </button>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setActionError(null);
                setShowCreateForm((prev) => !prev);
              }}
            >
              {showCreateForm ? 'Cancel' : 'New Event'}
            </button>
          </div>
        )}
      </div>

      {actionError && (
        <div className="inline-error" role="alert">
          {actionError}
        </div>
      )}

      {isOrganizer && showCreateForm && (
        <form className="card form-grid" onSubmit={handleCreateSubmit}>
          <h2>Create Event</h2>
          <label className="field">
            <span>Name</span>
            <input
              required
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Venue</span>
            <input
              required
              value={createForm.venue}
              onChange={(e) => setCreateForm({ ...createForm, venue: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Country / Timezone</span>
            <TimezoneSelect
              ariaLabel="Create event timezone"
              value={createForm.timezone}
              onChange={(timezone) => setCreateForm({ ...createForm, timezone })}
            />
          </label>
          <label className="field">
            <span>Start Date</span>
            <input
              type="date"
              required
              value={createForm.startDate}
              onChange={(e) => setCreateForm({ ...createForm, startDate: e.target.value })}
            />
          </label>
          <label className="field">
            <span>End Date</span>
            <input
              type="date"
              required
              value={createForm.endDate}
              onChange={(e) => setCreateForm({ ...createForm, endDate: e.target.value })}
            />
          </label>
          <label className="field field-full">
            <span>Description</span>
            <textarea
              required
              rows={3}
              value={createForm.description}
              onChange={(e) =>
                setCreateForm({ ...createForm, description: e.target.value })
              }
            />
          </label>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Create Event'}
            </button>
          </div>
        </form>
      )}

      {isOrganizer && editingId && (
        <form className="card form-grid" onSubmit={handleEditSubmit}>
          <h2>Edit Event</h2>
          <label className="field">
            <span>Name</span>
            <input
              required
              value={editForm.name}
              onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Venue</span>
            <input
              required
              value={editForm.venue}
              onChange={(e) => setEditForm({ ...editForm, venue: e.target.value })}
            />
          </label>
          <label className="field">
            <span>Country / Timezone</span>
            <TimezoneSelect
              ariaLabel="Edit event timezone"
              value={editForm.timezone}
              onChange={(timezone) => setEditForm({ ...editForm, timezone })}
            />
          </label>
          <label className="field">
            <span>Start Date</span>
            <input
              type="date"
              required
              value={editForm.startDate}
              onChange={(e) => setEditForm({ ...editForm, startDate: e.target.value })}
            />
          </label>
          <label className="field">
            <span>End Date</span>
            <input
              type="date"
              required
              value={editForm.endDate}
              onChange={(e) => setEditForm({ ...editForm, endDate: e.target.value })}
            />
          </label>
          <label className="field field-full">
            <span>Description</span>
            <textarea
              required
              rows={3}
              value={editForm.description}
              onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
            />
          </label>
          <div className="form-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setEditingId(null)}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <LoadingState message="Loading events..." />
      ) : error ? (
        <ErrorState message={error} onRetry={fetchEvents} />
      ) : events.length === 0 ? (
        <EmptyState
          title={
            viewMode === 'archived' ? 'No archived events' : 'No events found'
          }
          description={
            isOrganizer
              ? viewMode === 'archived'
                ? 'Archived events appear here until restored.'
                : 'Create an event to start scheduling sessions.'
              : 'No assigned events are currently visible.'
          }
        />
      ) : (
        <div className="card-list">
          {events.map((ev) => (
            <article key={ev.id} className="card event-card">
              <div className="event-card-main">
                <div>
                  <h2>
                    <Link to={`/events/${ev.id}`}>{ev.name}</Link>
                    {ev.isArchived && <span className="archived-tag">Archived</span>}
                  </h2>
                  <p className="muted">
                    {ev.venue} · {formatCalendarDate(ev.startDate)} to{' '}
                    {formatCalendarDate(ev.endDate)} ({ev.timezone})
                  </p>
                  <p>{ev.description}</p>
                  <p className="muted">Sessions: {ev.sessionCount ?? 0}</p>
                </div>
                <div className="card-actions">
                  <Link className="btn btn-secondary" to={`/events/${ev.id}`}>
                    Open
                  </Link>
                  {isOrganizer && (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => startEdit(ev)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => handleArchiveToggle(ev)}
                      >
                        {ev.isArchived ? 'Restore' : 'Archive'}
                      </button>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
