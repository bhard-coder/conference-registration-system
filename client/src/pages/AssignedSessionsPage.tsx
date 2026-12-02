import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/client';
import { listSessions } from '../api/events';
import { CapacityMeter } from '../components/CapacityMeter';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { useAuth } from '../context/AuthContext';
import type { SessionWithEvent } from '../types/domain';
import { formatSessionTimeInZone } from '../utils/dateFormat';

export function AssignedSessionsPage() {
  const { isOrganizer } = useAuth();
  const [sessions, setSessions] = useState<SessionWithEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await listSessions();
      setSessions(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load sessions');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  return (
    <div className="page">
      <div className="page-header">
        <h1>{isOrganizer ? 'All Active Sessions' : 'My Assigned Sessions'}</h1>
      </div>

      {loading ? (
        <LoadingState message="Loading sessions..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadSessions} />
      ) : sessions.length === 0 ? (
        <EmptyState
          title="No sessions available"
          description={
            isOrganizer
              ? 'Create an event and add sessions to manage check-in.'
              : 'You have not been assigned to any sessions yet.'
          }
        />
      ) : (
        <div className="card-list">
          {sessions.map((session) => (
            <article key={session.id} className="card session-card">
              <div className="event-card-main">
                <div className="session-info">
                  <h3>
                    <Link to={`/sessions/${session.id}`}>{session.title}</Link>
                  </h3>
                  <p className="muted">
                    {session.event.name} ·{' '}
                    {formatSessionTimeInZone(session.startTime, session.event.timezone)} ·{' '}
                    {session.durationMinutes} min · {session.location}
                  </p>
                  <CapacityMeter
                    occupied={session.occupiedSeats}
                    capacity={session.capacity}
                  />
                </div>
                <div className="card-actions">
                  <Link className="btn btn-secondary" to={`/sessions/${session.id}`}>
                    Session Details
                  </Link>
                  <Link
                    className="btn btn-primary"
                    to={`/registrations?sessionId=${session.id}`}
                  >
                    Registrations
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
