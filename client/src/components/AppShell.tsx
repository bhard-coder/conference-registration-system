import { useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export function AppShell({
  alertCount = 0,
  children,
}: {
  alertCount?: number;
  children: ReactNode;
}) {
  const { user, isOrganizer, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="menu-toggle"
            aria-label="Toggle navigation"
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            Menu
          </button>
          <span className="brand">Conference Desk</span>
        </div>
        {user && (
          <div className="topbar-user">
            <span className="user-pill">
              {user.name} ({user.role === 'ORGANIZER' ? 'Organizer' : 'Check-in Staff'})
            </span>
            <button type="button" className="btn btn-secondary" onClick={logout}>
              Sign out
            </button>
          </div>
        )}
      </header>

      <div className="shell-body">
        <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`}>
          <nav aria-label="Main navigation" className="nav-list">
            <NavLink to="/" end onClick={() => setMenuOpen(false)}>
              Dashboard
            </NavLink>
            {isOrganizer ? (
              <NavLink to="/events" onClick={() => setMenuOpen(false)}>
                Events
              </NavLink>
            ) : (
              <NavLink to="/sessions" onClick={() => setMenuOpen(false)}>
                Assigned Sessions
              </NavLink>
            )}
            <NavLink to="/registrations" onClick={() => setMenuOpen(false)}>
              Registrations
            </NavLink>
            <NavLink to="/alerts" onClick={() => setMenuOpen(false)}>
              Capacity Alerts
              {alertCount > 0 && <span className="nav-badge">{alertCount}</span>}
            </NavLink>
            {isOrganizer && (
              <NavLink to="/users" onClick={() => setMenuOpen(false)}>
                Staff Accounts
              </NavLink>
            )}
          </nav>
        </aside>

        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}
