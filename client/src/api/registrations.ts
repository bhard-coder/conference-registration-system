import { apiRequest } from './client';
import type {
  PaginatedRegistrations,
  RegistrationHistoryEntry,
  RegistrationItem,
  RegistrationStatus,
} from '../types/domain';

export interface ListRegistrationsParams {
  search?: string;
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
  input: { attendeeName: string; attendeeEmail: string; note?: string }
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
