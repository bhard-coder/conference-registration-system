import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { useAuth } from '../context/AuthContext';
import type { UserRole } from '../types/domain';

export function LoginPage() {
  const { user, login } = useAuth();
  const [role, setRole] = useState<UserRole>('ORGANIZER');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (user) {
    return <Navigate to="/events" replace />;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password, role);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-wrapper">
      <form className="card form-card" onSubmit={handleSubmit}>
        <h1>Sign in</h1>
        <div className="role-toggle" role="group" aria-label="Sign-in role">
          <button
            type="button"
            className={`btn ${role === 'ORGANIZER' ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={role === 'ORGANIZER'}
            onClick={() => setRole('ORGANIZER')}
          >
            Organizer
          </button>
          <button
            type="button"
            className={`btn ${role === 'STAFF' ? 'btn-primary' : 'btn-secondary'}`}
            aria-pressed={role === 'STAFF'}
            onClick={() => setRole('STAFF')}
          >
            Check-in Staff
          </button>
        </div>
        {error && (
          <div className="inline-error" role="alert">
            {error}
          </div>
        )}
        <label className="field">
          <span>Email</span>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </label>
        <button type="submit" className="btn btn-primary" disabled={submitting}>
          {submitting
            ? 'Signing in...'
            : `Sign in as ${role === 'ORGANIZER' ? 'Organizer' : 'Check-in Staff'}`}
        </button>
      </form>
    </div>
  );
}
