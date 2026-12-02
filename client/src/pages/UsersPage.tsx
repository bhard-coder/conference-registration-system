import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError } from '../api/client';
import {
  assignStaffToSession,
  listSessions,
  unassignStaffFromSession,
} from '../api/events';
import {
  activateUser,
  createStaffUser,
  deactivateUser,
  listUsers,
} from '../api/users';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { useAuth } from '../context/AuthContext';
import type { SessionWithEvent, User } from '../types/domain';

export function UsersPage() {
  const { user: currentUser, isOrganizer } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [sessions, setSessions] = useState<SessionWithEvent[]>([]);
  const [selectedSessionByUser, setSelectedSessionByUser] = useState<
    Record<string, string>
  >({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [list, sessionList] = await Promise.all([
        listUsers(),
        listSessions().catch(() => [] as SessionWithEvent[]),
      ]);
      setUsers(list);
      setSessions(sessionList.filter((session) => !session.event?.isArchived));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load accounts');
    } finally {
      setLoading(false);
    }
  }, []);

  async function handleAssignSession(userId: string, sessionId: string) {
    if (!sessionId) return;
    setActionError(null);
    try {
      await assignStaffToSession(sessionId, userId);
      setSelectedSessionByUser((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      await loadUsers();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to assign session'
      );
    }
  }

  async function handleDeassignSession(sessionId: string, userId: string) {
    setActionError(null);
    try {
      await unassignStaffFromSession(sessionId, userId);
      await loadUsers();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to deassign session'
      );
    }
  }

  useEffect(() => {
    if (isOrganizer) {
      loadUsers();
    } else {
      setLoading(false);
    }
  }, [isOrganizer, loadUsers]);

  async function handleCreateStaff(e: FormEvent) {
    e.preventDefault();
    setActionError(null);
    setSaving(true);
    try {
      await createStaffUser({ name, email, password });
      setName('');
      setEmail('');
      setPassword('');
      await loadUsers();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to create staff account'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDeactivate(targetId: string) {
    setActionError(null);
    try {
      await deactivateUser(targetId);
      await loadUsers();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to deactivate account'
      );
    }
  }

  async function handleActivate(targetId: string) {
    setActionError(null);
    try {
      await activateUser(targetId);
      await loadUsers();
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : 'Failed to activate account'
      );
    }
  }

  if (!isOrganizer) {
    return <ErrorState message="Only organizers can manage staff accounts." />;
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Staff Accounts</h1>
      </div>

      {actionError && (
        <div className="inline-error" role="alert">
          {actionError}
        </div>
      )}

      <form className="card form-grid" onSubmit={handleCreateStaff}>
        <h2>Create Check-in Staff Account</h2>
        <label className="field">
          <span>Full Name</span>
          <input
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Password (min 8 characters)</span>
          <input
            type="password"
            minLength={8}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Creating...' : 'Create Staff Account'}
          </button>
        </div>
      </form>

      {loading ? (
        <LoadingState message="Loading accounts..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadUsers} />
      ) : users.length === 0 ? (
        <EmptyState title="No accounts found" />
      ) : (
        <div className="card table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Allotted Active Sessions</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const allotted = u.assignedSessions ?? [];
                const assignedIds = new Set(allotted.map((s) => s.id));
                const availableSessions = sessions.filter(
                  (s) => !assignedIds.has(s.id)
                );
                const selectedSessionId =
                  selectedSessionByUser[u.id] ?? availableSessions[0]?.id ?? '';

                return (
                  <tr key={u.id}>
                    <td>{u.name}</td>
                    <td>{u.email}</td>
                    <td>{u.role === 'ORGANIZER' ? 'Organizer' : 'Check-in Staff'}</td>
                    <td>{u.isActive ? 'Active' : 'Deactivated'}</td>
                    <td>
                      {u.role === 'ORGANIZER' ? (
                        <span className="muted">All active sessions (Organizer)</span>
                      ) : (
                        <div>
                          {allotted.length === 0 ? (
                            <p className="muted">No sessions allotted</p>
                          ) : (
                            <ul className="assigned-session-list">
                              {allotted.map((session) => (
                                <li key={session.id} className="assigned-session-item">
                                  <Link to={`/sessions/${session.id}`}>
                                    {session.title} ({session.eventName})
                                  </Link>
                                  {u.isActive && (
                                    <button
                                      type="button"
                                      className="btn btn-secondary btn-sm"
                                      onClick={() =>
                                        handleDeassignSession(session.id, u.id)
                                      }
                                    >
                                      Deassign
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                          {u.isActive && availableSessions.length > 0 && (
                            <div className="assign-session-row">
                              <select
                                aria-label={`Assign session to ${u.name}`}
                                value={selectedSessionId}
                                onChange={(e) =>
                                  setSelectedSessionByUser((prev) => ({
                                    ...prev,
                                    [u.id]: e.target.value,
                                  }))
                                }
                              >
                                {availableSessions.map((session) => (
                                  <option key={session.id} value={session.id}>
                                    {session.title} ({session.event.name})
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={!selectedSessionId}
                                onClick={() =>
                                  handleAssignSession(u.id, selectedSessionId)
                                }
                              >
                                Assign
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      {u.id !== currentUser?.id &&
                        (u.isActive ? (
                          <button
                            type="button"
                            className="btn btn-secondary"
                            onClick={() => handleDeactivate(u.id)}
                          >
                            Deactivate
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => handleActivate(u.id)}
                          >
                            Activate
                          </button>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
