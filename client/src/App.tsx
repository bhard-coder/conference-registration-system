import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { EmptyState, LoadingState } from './components/States';
import { AuthProvider, useAuth } from './context/AuthContext';

function PlaceholderView({ title }: { title: string }) {
  return (
    <EmptyState
      title={title}
      description="Phase 1 foundation is ready. Feature views will be added incrementally in Phases 2–8."
    />
  );
}

function AppRoutes() {
  const { isLoading } = useAuth();

  if (isLoading) {
    return <LoadingState message="Checking session..." />;
  }

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<PlaceholderView title="Dashboard" />} />
        <Route path="/events" element={<PlaceholderView title="Events & Sessions" />} />
        <Route path="/registrations" element={<PlaceholderView title="Registrations" />} />
        <Route path="/alerts" element={<PlaceholderView title="Capacity Alerts" />} />
        <Route path="/users" element={<PlaceholderView title="Staff Accounts" />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AppShell>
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
