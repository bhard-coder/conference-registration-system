import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { listEvents, listSessions } from '../api/events';
import {
  addRegistrationNote,
  cancelRegistration,
  checkInRegistration,
  confirmRegistration,
  createRegistration,
  getRegistrationHistory,
  listRegistrations,
  updateRegistrationTicket,
} from '../api/registrations';
import { addToWaitlist } from '../api/waitlist';
import { PaginationControls } from '../components/PaginationControls';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type {
  EventItem,
  PaginationMeta,
  RegistrationHistoryEntry,
  RegistrationItem,
  RegistrationStatus,
  SessionWithEvent,
  TicketTier,
} from '../types/domain';
import {
  formatLocalDateTime,
  formatSessionTimeInZone,
} from '../utils/dateFormat';
import { SESSION_TICKETS, formatTicketLabel } from '../utils/tickets';

export function RegistrationsPage() {
  const { isOrganizer } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSessionId = searchParams.get('sessionId') ?? '';

  const [items, setItems] = useState<RegistrationItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 20,
    totalItems: 0,
    totalPages: 0,
  });
  const [events, setEvents] = useState<EventItem[]>([]);
  const [sessions, setSessions] = useState<SessionWithEvent[]>([]);

  const [search, setSearch] = useState('');
  const [emailFilter, setEmailFilter] = useState('');
  const [eventFilter, setEventFilter] = useState('');
  const [sessionFilter, setSessionFilter] = useState(initialSessionId);
  const [statusFilter, setStatusFilter] = useState<RegistrationStatus | ''>('');
  const [sortBy, setSortBy] = useState<'reservedAt' | 'status' | 'session'>('reservedAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [showCreate, setShowCreate] = useState(false);
  const [selectedSessionId, setSelectedSessionId] = useState(initialSessionId);
  const [attendeeName, setAttendeeName] = useState('');
  const [attendeeEmail, setAttendeeEmail] = useState('');
  const [ticketTier, setTicketTier] = useState<TicketTier>('SESSION_ONLY');
  const [initialNote, setInitialNote] = useState('');
  const [saving, setSaving] = useState(false);

  const [timelineRegId, setTimelineRegId] = useState<string | null>(null);
  const [history, setHistory] = useState<RegistrationHistoryEntry[]>([]);
  const [noteInput, setNoteInput] = useState('');

  const loadFiltersData = useCallback(async () => {
    const [eventsList, sessionsList] = await Promise.all([
      listEvents().catch(() => [] as EventItem[]),
      listSessions().catch(() => [] as SessionWithEvent[]),
    ]);
    setEvents(eventsList);
    setSessions(sessionsList);
    setSelectedSessionId((prev) => prev || sessionsList[0]?.id || '');
  }, []);

  const loadRegistrations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listRegistrations({
        search: search || undefined,
        email: emailFilter || undefined,
        eventId: eventFilter || undefined,
        sessionId: sessionFilter || undefined,
        status: statusFilter || undefined,
        sortBy,
        sortOrder,
        page,
        pageSize,
      });
      setItems(data.items);
      setPagination(data.pagination);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load registrations');
    } finally {
      setLoading(false);
    }
  }, [
    emailFilter,
    eventFilter,
    page,
    pageSize,
    search,
    sessionFilter,
    sortBy,
    sortOrder,
    statusFilter,
  ]);

  useEffect(() => {
    loadFiltersData();
  }, [loadFiltersData]);

  useEffect(() => {
    loadRegistrations();
  }, [loadRegistrations]);

  const filteredSessionOptions = eventFilter
    ? sessions.filter((s) => s.eventId === eventFilter)
    : sessions;

  function handleClearFilters() {
    setSearch('');
    setEmailFilter('');
    setEventFilter('');
    setSessionFilter('');
    setStatusFilter('');
    setSortBy('reservedAt');
    setSortOrder('desc');
    setPage(1);
    if (searchParams.has('sessionId')) {
      setSearchParams({});
    }
  }

  async function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!selectedSessionId) return;
    const selectedSession = sessions.find((s) => s.id === selectedSessionId);
    const isFull = selectedSession ? selectedSession.remainingSeats === 0 : false;
    setActionError(null);
    setSaving(true);
    try {
      if (isFull) {
        await addToWaitlist(selectedSessionId, {
          attendeeName,
          attendeeEmail,
          ticketTier,
          note: initialNote || undefined,
        });
      } else {
        await createRegistration(selectedSessionId, {
          attendeeName,
          attendeeEmail,
          ticketTier,
          note: initialNote || undefined,
        });
      }
      setAttendeeName('');
      setAttendeeEmail('');
      setTicketTier('SESSION_ONLY');
      setInitialNote('');
      setShowCreate(false);
      window.dispatchEvent(new Event('alerts-updated'));
      await Promise.all([loadRegistrations(), loadFiltersData()]);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : isFull
            ? 'Failed to add attendee to waiting list'
            : 'Failed to create registration'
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
      window.dispatchEvent(new Event('alerts-updated'));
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

  async function handleTicketChange(regId: string, nextTier: TicketTier) {
    setActionError(null);
    try {
      await updateRegistrationTicket(regId, nextTier);
      await loadRegistrations();
      if (timelineRegId === regId) {
        setHistory(await getRegistrationHistory(regId));
      }
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to update attendee ticket'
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

  const hasActiveFilters = Boolean(
    search || emailFilter || eventFilter || sessionFilter || statusFilter
  );
  const rangeStart =
    pagination.totalItems === 0 ? 0 : (pagination.page - 1) * pagination.pageSize + 1;
  const rangeEnd = Math.min(
    pagination.totalItems,
    pagination.page * pagination.pageSize
  );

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
                  {s.event.name} — {s.title} (
                  {s.remainingSeats === 0
                    ? 'Full — Waitlist available'
                    : `${s.remainingSeats} left`}
                  )
                </option>
              ))}
            </select>
          </label>
          {sessions.find((s) => s.id === selectedSessionId)?.remainingSeats ===
            0 && (
            <div className="field field-full muted">
              Selected session is at full capacity — submitting will add the
              attendee to the waiting list.
            </div>
          )}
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
            <span>Ticket Tier</span>
            <select
              aria-label="Ticket tier"
              value={ticketTier}
              onChange={(e) => setTicketTier(e.target.value as TicketTier)}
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
              value={initialNote}
              onChange={(e) => setInitialNote(e.target.value)}
            />
          </label>
          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving
                ? 'Saving...'
                : sessions.find((s) => s.id === selectedSessionId)?.remainingSeats === 0
                  ? 'Add to Waitlist'
                  : 'Reserve Seat'}
            </button>
          </div>
        </form>
      )}

      <div className="card filter-bar">
        <input
          type="search"
          aria-label="Search registrations"
          placeholder="Search attendee name or email..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <input
          type="search"
          aria-label="Filter by attendee email"
          placeholder="Filter by attendee email..."
          value={emailFilter}
          onChange={(e) => {
            setEmailFilter(e.target.value);
            setPage(1);
          }}
        />
        <select
          aria-label="Filter by event"
          value={eventFilter}
          onChange={(e) => {
            const nextEventId = e.target.value;
            setEventFilter(nextEventId);
            if (
              nextEventId &&
              sessionFilter &&
              !sessions.some(
                (s) => s.id === sessionFilter && s.eventId === nextEventId
              )
            ) {
              setSessionFilter('');
            }
            setPage(1);
          }}
        >
          <option value="">All visible events</option>
          {events.map((ev) => (
            <option key={ev.id} value={ev.id}>
              {ev.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by session"
          value={sessionFilter}
          onChange={(e) => {
            setSessionFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All visible sessions</option>
          {filteredSessionOptions.map((s) => (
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
          value={sortBy}
          onChange={(e) => {
            setSortBy(e.target.value as 'reservedAt' | 'status' | 'session');
            setPage(1);
          }}
        >
          <option value="reservedAt">Sort: Reserved Time</option>
          <option value="status">Sort: Status</option>
          <option value="session">Sort: Session</option>
        </select>
        <select
          aria-label="Sort order"
          value={sortOrder}
          onChange={(e) => {
            setSortOrder(e.target.value as 'asc' | 'desc');
            setPage(1);
          }}
        >
          <option value="desc">Descending</option>
          <option value="asc">Ascending</option>
        </select>
        <select
          aria-label="Page size"
          value={String(pageSize)}
          onChange={(e) => {
            setPageSize(Number(e.target.value));
            setPage(1);
          }}
        >
          <option value="10">10 per page</option>
          <option value="20">20 per page</option>
          <option value="50">50 per page</option>
          <option value="100">100 per page</option>
        </select>
        {hasActiveFilters && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleClearFilters}
          >
            Clear Filters
          </button>
        )}
      </div>

      {!loading && !error && (
        <div className="muted" role="status">
          Showing {rangeStart}–{rangeEnd} of {pagination.totalItems} matching
          registrations
        </div>
      )}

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
                      <span className="ticket-badge">
                        {formatTicketLabel(reg.ticketTier, reg.ticketPriceInr)}
                      </span>
                      {isOrganizer &&
                        reg.status !== 'CANCELLED' &&
                        reg.status !== 'EXPIRED' && (
                          <select
                            aria-label={`Change ticket for ${reg.attendeeName}`}
                            value={reg.ticketTier ?? 'SESSION_ONLY'}
                            onChange={(e) =>
                              handleTicketChange(reg.id, e.target.value as TicketTier)
                            }
                          >
                            {SESSION_TICKETS.map((ticket) => (
                              <option key={ticket.tier} value={ticket.tier}>
                                Rs. {ticket.priceInr} — {ticket.label}
                              </option>
                            ))}
                          </select>
                        )}
                      <span className="muted">
                        Reserved:{' '}
                        {formatSessionTimeInZone(
                          reg.reservedAt,
                          reg.session?.event.timezone ?? 'UTC'
                        )}
                      </span>
                      {reg.status === 'RESERVED' && (
                        <span className="muted">
                          Expires:{' '}
                          {formatSessionTimeInZone(
                            reg.expiresAt,
                            reg.session?.event.timezone ?? 'UTC'
                          )}
                        </span>
                      )}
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
                            at {formatLocalDateTime(entry.createdAt)}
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
