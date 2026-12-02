import { apiRequest } from './client';
import type {
  CreateEventInput,
  CreateSessionInput,
  EventDetail,
  EventItem,
  SessionItem,
  UpdateEventInput,
  UpdateSessionInput,
} from '../types/domain';

export async function listEvents(includeArchived = false): Promise<EventItem[]> {
  const query = includeArchived ? '?includeArchived=true' : '';
  const data = await apiRequest<{ events: EventItem[] }>(`/events${query}`);
  return data.events;
}

export async function createEvent(input: CreateEventInput): Promise<EventItem> {
  const data = await apiRequest<{ event: EventItem }>('/events', {
    method: 'POST',
    body: input,
  });
  return data.event;
}

export async function getEventById(eventId: string): Promise<EventDetail> {
  const data = await apiRequest<{ event: EventDetail }>(`/events/${eventId}`);
  return data.event;
}

export async function updateEvent(
  eventId: string,
  input: UpdateEventInput
): Promise<EventItem> {
  const data = await apiRequest<{ event: EventItem }>(`/events/${eventId}`, {
    method: 'PATCH',
    body: input,
  });
  return data.event;
}

export async function archiveEvent(eventId: string): Promise<EventItem> {
  const data = await apiRequest<{ event: EventItem }>(`/events/${eventId}/archive`, {
    method: 'PATCH',
  });
  return data.event;
}

export async function restoreEvent(eventId: string): Promise<EventItem> {
  const data = await apiRequest<{ event: EventItem }>(`/events/${eventId}/restore`, {
    method: 'PATCH',
  });
  return data.event;
}

export async function listEventSessions(eventId: string): Promise<SessionItem[]> {
  const data = await apiRequest<{ sessions: SessionItem[] }>(
    `/events/${eventId}/sessions`
  );
  return data.sessions;
}

export async function getSessionById(sessionId: string): Promise<SessionItem> {
  const data = await apiRequest<{ session: SessionItem }>(`/sessions/${sessionId}`);
  return data.session;
}

export async function createSession(
  eventId: string,
  input: CreateSessionInput
): Promise<SessionItem> {
  const data = await apiRequest<{ session: SessionItem }>(
    `/events/${eventId}/sessions`,
    {
      method: 'POST',
      body: input,
    }
  );
  return data.session;
}

export async function updateSession(
  sessionId: string,
  input: UpdateSessionInput
): Promise<SessionItem> {
  const data = await apiRequest<{ session: SessionItem }>(`/sessions/${sessionId}`, {
    method: 'PATCH',
    body: input,
  });
  return data.session;
}

export async function deleteSession(sessionId: string): Promise<void> {
  await apiRequest<void>(`/sessions/${sessionId}`, {
    method: 'DELETE',
  });
}
