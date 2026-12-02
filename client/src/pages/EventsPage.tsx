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
import { useAuth } from '../context/AuthContext';
import type { CreateEventInput, EventItem } from '../types/domain';

const EMPTY_FORM: CreateEventInput = {
  name: '',
  description: '',
  timezone: 'UTC',
  startDate: '',
  endDate: '',
  venue: '',
};

export function EventsPage() {
  const { isOrganizer } = useAuth();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createForm, setCreateForm] = useState<CreateEventInput>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<CreateEventInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const fetchEvents = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const items = await listEvents(isOrganizer && includeArchived);
      setEvents(items);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load events');
    } finally {
      setLoading(false);
    }
  }, [includeArchived, isOrganizer]);

  useEffect(() => {
    fetchEvents();
  }, [fetchEvents]);

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setSaving(true);
    try {
      await createEvent(createForm);
      setCreateForm(EMPTY_FORM);
      setShowCreateForm(false);
      await fetchEvents();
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
        <h1>{isOrganizer ? 'Events' : 'Assigned Events'}</h1>
        {isOrganizer && (
          <div className="header-actions">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={includeArchived}
                onChange={(e) => setIncludeArchived(e.target.checked)}
              />
              <span>Show archived</span>
            </label>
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
            <span>Timezone (IANA, e.g. America/New_York)</span>
            <input
              required
              value={createForm.timezone}
              onChange={(e) => setCreateForm({ ...createForm, timezone: e.target.value })}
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
            <span>Timezone (IANA)</span>
            <input
              required
              value={editForm.timezone}
              onChange={(e) => setEditForm({ ...editForm, timezone: e.target.value })}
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
          title="No events found"
          description={
            isOrganizer
              ? 'Create an event to start scheduling sessions.'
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
                    {ev.venue} · {ev.startDate} to {ev.endDate} ({ev.timezone})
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
