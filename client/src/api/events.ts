import { apiRequest } from './client';
import type {
  CreateEventInput,
  CreateSessionInput,
  EventDetail,
  EventItem,
  SessionDetail,
  SessionItem,
  SessionWithEvent,
  UpdateEventInput,
  UpdateSessionInput,
  User,
} from '../types/domain';

export interface ListEventsOptions {
  includeArchived?: boolean;
  archivedOnly?: boolean;
}

export async function listEvents(
  options: boolean | ListEventsOptions = false
): Promise<EventItem[]> {
  const opts: ListEventsOptions =
    typeof options === 'boolean' ? { includeArchived: options } : options;

  const params = new URLSearchParams();
  if (opts.archivedOnly) {
    params.set('archivedOnly', 'true');
  } else if (opts.includeArchived) {
    params.set('includeArchived', 'true');
  }

  const qs = params.toString();
  const data = await apiRequest<{ events: EventItem[] }>(`/events${qs ? `?${qs}` : ''}`);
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

export async function listSessions(eventId?: string): Promise<SessionWithEvent[]> {
  const query = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
  const data = await apiRequest<{ sessions: SessionWithEvent[] }>(`/sessions${query}`);
  return data.sessions;
}

export async function listEventSessions(eventId: string): Promise<SessionItem[]> {
  const data = await apiRequest<{ sessions: SessionItem[] }>(
    `/events/${eventId}/sessions`
  );
  return data.sessions;
}

export async function getSessionById(sessionId: string): Promise<SessionDetail> {
  const data = await apiRequest<{ session: SessionDetail }>(`/sessions/${sessionId}`);
  return data.session;
}

export async function listSessionStaff(sessionId: string): Promise<User[]> {
  const data = await apiRequest<{ staff: User[] }>(`/sessions/${sessionId}/staff`);
  return data.staff;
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

export async function listStaffUsers(): Promise<User[]> {
  const data = await apiRequest<{ users: User[] }>(
    '/users?role=STAFF&activeOnly=true'
  );
  return data.users;
}

export async function assignStaffToSession(
  sessionId: string,
  userId: string
): Promise<void> {
  await apiRequest(`/sessions/${sessionId}/staff`, {
    method: 'POST',
    body: { userId },
  });
}

export async function unassignStaffFromSession(
  sessionId: string,
  userId: string
): Promise<void> {
  await apiRequest(`/sessions/${sessionId}/staff/${userId}`, {
    method: 'DELETE',
  });
}
