import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/client';
import { dismissAlert, listAlerts } from '../api/alerts';
import { CapacityMeter } from '../components/CapacityMeter';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { useAuth } from '../context/AuthContext';
import type { CapacityAlertItem } from '../types/domain';
import { formatSessionTimeInZone } from '../utils/dateFormat';

export function AlertsPage() {
  const { isOrganizer } = useAuth();
  const [alerts, setAlerts] = useState<CapacityAlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listAlerts();
      setAlerts(data.alerts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load capacity alerts');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAlerts();
  }, [loadAlerts]);

  async function handleDismiss(sessionId: string) {
    setActionError(null);
    try {
      await dismissAlert(sessionId);
      await loadAlerts();
      window.dispatchEvent(new Event('alerts-updated'));
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : 'Failed to dismiss alert');
    }
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>At-Capacity Alerts</h1>
      </div>

      {actionError && (
        <div className="inline-error" role="alert">
          {actionError}
        </div>
      )}

      {loading ? (
        <LoadingState message="Loading capacity alerts..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAlerts} />
      ) : alerts.length === 0 ? (
        <EmptyState
          title="No active capacity alerts"
          description="Sessions appear here when active bookings reach full seat capacity."
        />
      ) : (
        <div className="card-list">
          {alerts.map((alert) => (
            <article key={alert.sessionId} className="card">
              <div className="event-card-main">
                <div className="session-info">
                  <h3>
                    <Link to={`/sessions/${alert.session.id}`}>
                      {alert.session.title}
                    </Link>
                  </h3>
                  <p className="muted">
                    {alert.session.event.name} ·{' '}
                    {formatSessionTimeInZone(
                      alert.session.startTime,
                      alert.session.event.timezone
                    )}{' '}
                    · {alert.session.location}
                  </p>
                  <CapacityMeter
                    occupied={alert.occupiedSeats}
                    capacity={alert.session.capacity}
                  />
                </div>
                <div className="card-actions">
                  <Link
                    to={`/sessions/${alert.session.id}`}
                    className="btn btn-secondary"
                  >
                    Open Session
                  </Link>
                  {isOrganizer && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => handleDismiss(alert.sessionId)}
                    >
                      Dismiss
                    </button>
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
