import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { listSessions } from '../api/events';
import {
  addRegistrationNote,
  cancelRegistration,
  checkInRegistration,
  confirmRegistration,
  createRegistration,
  getRegistrationHistory,
  listRegistrations,
} from '../api/registrations';
import { PaginationControls } from '../components/PaginationControls';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { StatusBadge } from '../components/StatusBadge';
import type {
  PaginationMeta,
  RegistrationHistoryEntry,
  RegistrationItem,
  RegistrationStatus,
  SessionWithEvent,
} from '../types/domain';
import { formatSessionTimeInZone } from '../utils/dateFormat';

export function RegistrationsPage() {
  const [items, setItems] = useState<RegistrationItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 20,
    totalItems: 0,
    totalPages: 0,
  });
  const [sessions, setSessions] = useState<SessionWithEvent[]>([]);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<RegistrationStatus | ''>('');
  const [sessionFilter, setSessionFilter] = useState('');
  const [sortBy, setSortBy] = useState<'reservedAt' | 'status' | 'session'>('reservedAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [selectedSessionId, setSelectedSessionId] = useState('');
  const [attendeeName, setAttendeeName] = useState('');
  const [attendeeEmail, setAttendeeEmail] = useState('');
  const [initialNote, setInitialNote] = useState('');
  const [saving, setSaving] = useState(false);

  const [timelineRegId, setTimelineRegId] = useState<string | null>(null);
  const [history, setHistory] = useState<RegistrationHistoryEntry[]>([]);
  const [noteInput, setNoteInput] = useState('');

  const loadSessions = useCallback(async () => {
    try {
      const list = await listSessions();
      setSessions(list);
      setSelectedSessionId((prev) => prev || list[0]?.id || '');
    } catch {
      // Sessions dropdown is best-effort; registration query error handles page state
    }
  }, []);

  const loadRegistrations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listRegistrations({
        search: search || undefined,
        status: statusFilter || undefined,
        sessionId: sessionFilter || undefined,
        sortBy,
        sortOrder,
        page,
        pageSize: 20,
      });
      setItems(data.items);
      setPagination(data.pagination);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load registrations');
    } finally {
      setLoading(false);
    }
  }, [page, search, sessionFilter, sortBy, sortOrder, statusFilter]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    loadRegistrations();
  }, [loadRegistrations]);

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedSessionId) return;
    setActionError(null);
    setSaving(true);
    try {
      await createRegistration(selectedSessionId, {
        attendeeName,
        attendeeEmail,
        note: initialNote || undefined,
      });
      setAttendeeName('');
      setAttendeeEmail('');
      setInitialNote('');
      setShowCreate(false);
      await Promise.all([loadRegistrations(), loadSessions()]);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to create registration'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleTransition(
    regId: string,
    action: 'confirm' | 'check-in' | 'cancel'
  ) {
    setActionError(null);
    try {
      if (action === 'confirm') await confirmRegistration(regId);
      if (action === 'check-in') await checkInRegistration(regId);
      if (action === 'cancel') await cancelRegistration(regId);
      await loadRegistrations();
      if (timelineRegId === regId) {
        setHistory(await getRegistrationHistory(regId));
      }
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to update registration status'
      );
    }
  }

  async function toggleTimeline(regId: string) {
    if (timelineRegId === regId) {
      setTimelineRegId(null);
      return;
    }
    setActionError(null);
    try {
      const entries = await getRegistrationHistory(regId);
      setHistory(entries);
      setTimelineRegId(regId);
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to load registration history'
      );
    }
  }

  async function handleAddNote(e: FormEvent) {
    e.preventDefault();
    if (!timelineRegId || !noteInput.trim()) return;
    setActionError(null);
    try {
      await addRegistrationNote(timelineRegId, noteInput);
      setNoteInput('');
      setHistory(await getRegistrationHistory(timelineRegId));
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to add note');
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Registrations</h1>
        <button
          type="button"
          className="btn btn-primary"
          disabled={sessions.length === 0}
          onClick={() => {
            setActionError(null);
            setShowCreate((prev) => !prev);
          }}
        >
          {showCreate ? 'Cancel' : 'Register Attendee'}
        </button>
      </div>

      {actionError && (
        <div className="inline-error" role="alert">
          {actionError}
        </div>
      )}

      {showCreate && (
        <form className="card form-grid" onSubmit={handleCreateSubmit}>
          <h2>New Registration</h2>
          <label className="field">
            <span>Session</span>
            <select
              required
              value={selectedSessionId}
              onChange={(e) => setSelectedSessionId(e.target.value)}
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.event.name} — {s.title} ({s.remainingSeats} left)
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Attendee Name</span>
            <input
              required
              value={attendeeName}
              onChange={(e) => setAttendeeName(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Attendee Email</span>
            <input
              type="email"
              required
              value={attendeeEmail}
              onChange={(e) => setAttendeeEmail(e.target.value)}
            />
          </label>
          <label className="field">
            <span>Note (optional)</span>
            <input
              value={initialNote}
              onChange={(e) => setInitialNote(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Booking...' : 'Reserve Seat'}
            </button>
          </div>
        </form>
      )}

      <div className="card filter-bar">
        <input
          type="search"
          placeholder="Search attendee name or email..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Filter by session"
          value={sessionFilter}
          onChange={(e) => {
            setSessionFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All visible sessions</option>
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {s.event.name} — {s.title}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as RegistrationStatus | '');
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option value="RESERVED">Reserved</option>
          <option value="CONFIRMED">Confirmed</option>
          <option value="CHECKED_IN">Checked In</option>
          <option value="CANCELLED">Cancelled</option>
          <option value="EXPIRED">Expired</option>
        </select>
        <select
          aria-label="Sort by"
          value={`${sortBy}:${sortOrder}`}
          onChange={(e) => {
            const [col, ord] = e.target.value.split(':') as [
              'reservedAt' | 'status' | 'session',
              'asc' | 'desc',
            ];
            setSortBy(col);
            setSortOrder(ord);
            setPage(1);
          }}
        >
          <option value="reservedAt:desc">Newest reserved</option>
          <option value="reservedAt:asc">Oldest reserved</option>
          <option value="status:asc">Status (A-Z)</option>
          <option value="session:asc">Session (A-Z)</option>
        </select>
      </div>

      {loading ? (
        <LoadingState message="Loading registrations..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadRegistrations} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No registrations found"
          description="Try clearing filters or register an attendee."
        />
      ) : (
        <>
          <div className="card-list">
            {items.map((reg) => (
              <article key={reg.id} className="card">
                <div className="event-card-main">
                  <div>
                    <h3>
                      {reg.attendeeName}{' '}
                      <span className="muted">({reg.attendeeEmail})</span>
                    </h3>
                    {reg.session && (
                      <p className="muted">
                        {reg.session.event.name} — {reg.session.title} ·{' '}
                        {formatSessionTimeInZone(
                          reg.session.startTime,
                          reg.session.event.timezone
                        )}
                      </p>
                    )}
                    <div className="header-actions">
                      <StatusBadge status={reg.status} />
                      <span className="muted">
                        Reserved:{' '}
                        {formatSessionTimeInZone(
                          reg.reservedAt,
                          reg.session?.event.timezone ?? 'UTC'
                        )}
                      </span>
                    </div>
                  </div>
                  <div className="card-actions">
                    {reg.status === 'RESERVED' && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => handleTransition(reg.id, 'confirm')}
                      >
                        Confirm
                      </button>
                    )}
                    {reg.status === 'CONFIRMED' && (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => handleTransition(reg.id, 'check-in')}
                      >
                        Check In
                      </button>
                    )}
                    {(reg.status === 'RESERVED' || reg.status === 'CONFIRMED') && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => handleTransition(reg.id, 'cancel')}
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => toggleTimeline(reg.id)}
                    >
                      {timelineRegId === reg.id ? 'Hide History' : 'History'}
                    </button>
                  </div>
                </div>

                {timelineRegId === reg.id && (
                  <div className="subpanel">
                    <h4>Immutable History</h4>
                    <ul className="timeline-list">
                      {history.map((entry) => (
                        <li key={entry.id}>
                          <strong>{entry.entryType}</strong>
                          {entry.toStatus && (
                            <span>
                              {' '}
                              ({entry.fromStatus ?? 'NEW'} → {entry.toStatus})
                            </span>
                          )}{' '}
                          ·{' '}
                          <span className="muted">
                            {entry.actorType === 'SYSTEM'
                              ? 'System'
                              : (entry.actor?.name ?? 'User')}{' '}
                            at {new Date(entry.createdAt).toLocaleString()}
                          </span>
                          {entry.note && <div className="muted">{entry.note}</div>}
                        </li>
                      ))}
                    </ul>
                    <form className="header-actions" onSubmit={handleAddNote}>
                      <input
                        placeholder="Add staff note..."
                        value={noteInput}
                        onChange={(e) => setNoteInput(e.target.value)}
                      />
                      <button type="submit" className="btn btn-secondary">
                        Add Note
                      </button>
                    </form>
                  </div>
                )}
              </article>
            ))}
          </div>

          <PaginationControls pagination={pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  );
}
