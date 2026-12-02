import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { listAlerts } from './api/alerts';
import { AppShell } from './components/AppShell';
import { LoadingState } from './components/States';
import { AuthProvider, useAuth } from './context/AuthContext';
import { AlertsPage } from './pages/AlertsPage';
import { AssignedSessionsPage } from './pages/AssignedSessionsPage';
import { DashboardPage } from './pages/DashboardPage';
import { EventDetailPage } from './pages/EventDetailPage';
import { EventsPage } from './pages/EventsPage';
import { LoginPage } from './pages/LoginPage';
import { RegistrationsPage } from './pages/RegistrationsPage';
import { SessionDetailPage } from './pages/SessionDetailPage';
import { UsersPage } from './pages/UsersPage';

function ProtectedShell({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();
  const [alertCount, setAlertCount] = useState(0);

  const refreshAlertCount = useCallback(async () => {
    if (!user) return;
    try {
      const res = await listAlerts();
      setAlertCount(res.activeCount);
    } catch {
      // Keep existing badge count on transient polling errors
    }
  }, [user]);

  useEffect(() => {
    refreshAlertCount();
  }, [refreshAlertCount, location.pathname]);

  useEffect(() => {
    const handler = () => {
      void refreshAlertCount();
    };
    window.addEventListener('alerts-updated', handler);
    return () => window.removeEventListener('alerts-updated', handler);
  }, [refreshAlertCount]);

  if (isLoading) {
    return <LoadingState message="Checking session..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <AppShell alertCount={alertCount}>{children}</AppShell>;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <ProtectedShell>
            <DashboardPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/events"
        element={
          <ProtectedShell>
            <EventsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/events/:id"
        element={
          <ProtectedShell>
            <EventDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/sessions"
        element={
          <ProtectedShell>
            <AssignedSessionsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/sessions/:id"
        element={
          <ProtectedShell>
            <SessionDetailPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/registrations"
        element={
          <ProtectedShell>
            <RegistrationsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/alerts"
        element={
          <ProtectedShell>
            <AlertsPage />
          </ProtectedShell>
        }
      />
      <Route
        path="/users"
        element={
          <ProtectedShell>
            <UsersPage />
          </ProtectedShell>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
