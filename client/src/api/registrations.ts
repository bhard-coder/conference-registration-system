import { ApiError, apiRequest, getStoredToken } from './client';
import type {
  CsvImportResult,
  PaginatedRegistrations,
  RegistrationHistoryEntry,
  RegistrationItem,
  RegistrationStatus,
  TicketTier,
} from '../types/domain';

export interface ListRegistrationsParams {
  search?: string;
  email?: string;
  eventId?: string;
  sessionId?: string;
  status?: RegistrationStatus | '';
  sortBy?: 'reservedAt' | 'status' | 'session';
  sortOrder?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export async function listRegistrations(
  params: ListRegistrationsParams = {}
): Promise<PaginatedRegistrations> {
  const searchParams = new URLSearchParams();
  if (params.search) searchParams.set('search', params.search);
  if (params.email) searchParams.set('email', params.email);
  if (params.eventId) searchParams.set('eventId', params.eventId);
  if (params.sessionId) searchParams.set('sessionId', params.sessionId);
  if (params.status) searchParams.set('status', params.status);
  if (params.sortBy) searchParams.set('sortBy', params.sortBy);
  if (params.sortOrder) searchParams.set('sortOrder', params.sortOrder);
  if (params.page) searchParams.set('page', String(params.page));
  if (params.pageSize) searchParams.set('pageSize', String(params.pageSize));

  const qs = searchParams.toString();
  return apiRequest<PaginatedRegistrations>(`/registrations${qs ? `?${qs}` : ''}`);
}

export async function createRegistration(
  sessionId: string,
  input: {
    attendeeName: string;
    attendeeEmail: string;
    ticketTier?: TicketTier;
    note?: string;
  }
): Promise<RegistrationItem> {
  const data = await apiRequest<{ registration: RegistrationItem }>(
    `/sessions/${sessionId}/registrations`,
    {
      method: 'POST',
      body: input,
    }
  );
  return data.registration;
}

export async function confirmRegistration(
  id: string,
  note?: string
): Promise<RegistrationItem> {
  const data = await apiRequest<{ registration: RegistrationItem }>(
    `/registrations/${id}/confirm`,
    {
      method: 'POST',
      body: note ? { note } : {},
    }
  );
  return data.registration;
}

export async function checkInRegistration(
  id: string,
  note?: string
): Promise<RegistrationItem> {
  const data = await apiRequest<{ registration: RegistrationItem }>(
    `/registrations/${id}/check-in`,
    {
      method: 'POST',
      body: note ? { note } : {},
    }
  );
  return data.registration;
}

export async function cancelRegistration(
  id: string,
  note?: string
): Promise<RegistrationItem> {
  const data = await apiRequest<{ registration: RegistrationItem }>(
    `/registrations/${id}/cancel`,
    {
      method: 'POST',
      body: note ? { note } : {},
    }
  );
  return data.registration;
}

export async function updateRegistrationTicket(
  id: string,
  ticketTier: TicketTier
): Promise<RegistrationItem> {
  const data = await apiRequest<{ registration: RegistrationItem }>(
    `/registrations/${id}/ticket`,
    {
      method: 'PATCH',
      body: { ticketTier },
    }
  );
  return data.registration;
}

export async function getRegistrationHistory(
  id: string
): Promise<RegistrationHistoryEntry[]> {
  const data = await apiRequest<{ history: RegistrationHistoryEntry[] }>(
    `/registrations/${id}/history`
  );
  return data.history;
}

export async function addRegistrationNote(
  id: string,
  note: string
): Promise<RegistrationHistoryEntry> {
  const data = await apiRequest<{ entry: RegistrationHistoryEntry }>(
    `/registrations/${id}/notes`,
    {
      method: 'POST',
      body: { note },
    }
  );
  return data.entry;
}

export async function importSessionCsv(
  sessionId: string,
  file: File
): Promise<CsvImportResult> {
  const formData = new FormData();
  formData.append('file', file);
  return apiRequest<CsvImportResult>(
    `/sessions/${sessionId}/registrations/import`,
    {
      method: 'POST',
      body: formData,
    }
  );
}

export async function exportSessionCsv(sessionId: string): Promise<void> {
  const baseUrl = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api';
  const token = getStoredToken();
  const response = await fetch(
    `${baseUrl}/sessions/${sessionId}/registrations/export`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    }
  );

  if (!response.ok) {
    throw new ApiError(
      response.status,
      'EXPORT_ERROR',
      `Failed to export CSV (status ${response.status})`
    );
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `session-${sessionId}-checkin-sheet.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
