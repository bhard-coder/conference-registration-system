import type { ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { EmptyState, LoadingState } from './components/States';
import { AuthProvider, useAuth } from './context/AuthContext';
import { EventDetailPage } from './pages/EventDetailPage';
import { EventsPage } from './pages/EventsPage';
import { LoginPage } from './pages/LoginPage';
import { RegistrationsPage } from './pages/RegistrationsPage';

function PlaceholderView({ title }: { title: string }) {
  return (
    <EmptyState
      title={title}
      description="This section will be implemented in the next phase."
    />
  );
}

function ProtectedShell({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();

  if (isLoading) {
    return <LoadingState message="Checking session..." />;
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <AppShell>{children}</AppShell>;
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={
          <ProtectedShell>
            <PlaceholderView title="Dashboard" />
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
            <PlaceholderView title="Capacity Alerts" />
          </ProtectedShell>
        }
      />
      <Route
        path="/users"
        element={
          <ProtectedShell>
            <PlaceholderView title="Staff Accounts" />
          </ProtectedShell>
        }
      />
      <Route path="*" element={<Navigate to="/events" replace />} />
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
