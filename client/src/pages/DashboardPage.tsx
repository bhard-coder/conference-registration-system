import { useCallback, useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ApiError } from '../api/client';
import { getDashboard } from '../api/dashboard';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { useAuth } from '../context/AuthContext';
import type { DashboardData } from '../types/domain';
import { formatCalendarDate } from '../utils/dateFormat';

export function DashboardPage() {
  const { isOrganizer } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getDashboard());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (loading) {
    return <LoadingState message="Loading dashboard..." />;
  }

  if (error || !data) {
    return <ErrorState message={error ?? 'Dashboard unavailable'} onRetry={loadDashboard} />;
  }

  const statusChartData = [
    { status: 'Reserved', count: data.byStatus.RESERVED },
    { status: 'Confirmed', count: data.byStatus.CONFIRMED },
    { status: 'Checked In', count: data.byStatus.CHECKED_IN },
    { status: 'Cancelled', count: data.byStatus.CANCELLED },
    { status: 'Expired', count: data.byStatus.EXPIRED },
  ];

  return (
    <div className="page">
      <div className="page-header">
        <div>
          <h1>{isOrganizer ? 'Dashboard' : 'My Assigned Sessions Dashboard'}</h1>
          <p className="muted">Reporting timezone: {data.timezone}</p>
        </div>
      </div>

      <div className="kpi-grid">
        <div className="card kpi-card">
          <span className="muted">Sessions Today</span>
          <strong className="kpi-value">{data.kpis.sessionsToday}</strong>
        </div>
        <div className="card kpi-card">
          <span className="muted">Checked In Today</span>
          <strong className="kpi-value">{data.kpis.checkedInToday}</strong>
        </div>
        <div className="card kpi-card">
          <span className="muted">Expired This Week</span>
          <strong className="kpi-value">{data.kpis.expiredThisWeek}</strong>
        </div>
        <div className="card kpi-card">
          <span className="muted">Sessions At Capacity</span>
          <strong className="kpi-value">{data.kpis.sessionsAtCapacity}</strong>
        </div>
      </div>

      <div className="chart-grid">
        <section className="card chart-card">
          <h2>Registrations by Status</h2>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={statusChartData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="status" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" name="Registrations" fill="#2563eb" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card chart-card">
          <h2>Check-ins per Day (Last 14 Days)</h2>
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={260}>
              <LineChart
                data={data.checkInsLast14Days.map((item) => ({
                  ...item,
                  date: formatCalendarDate(item.date),
                }))}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Line
                  type="monotone"
                  dataKey="count"
                  name="Check-ins"
                  stroke="#16a34a"
                  strokeWidth={2}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <section className="card chart-card">
        <h2>Registrations by Session</h2>
        {data.bySession.length === 0 ? (
          <EmptyState
            title="No active sessions"
            description="Create events and sessions to see per-session breakdowns."
          />
        ) : (
          <div className="chart-box">
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={data.bySession}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="title" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Legend />
                <Bar dataKey="reserved" stackId="a" name="Reserved" fill="#f59e0b" />
                <Bar dataKey="confirmed" stackId="a" name="Confirmed" fill="#2563eb" />
                <Bar dataKey="checkedIn" stackId="a" name="Checked In" fill="#16a34a" />
                <Bar dataKey="remaining" stackId="a" name="Remaining" fill="#cbd5e1" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}
