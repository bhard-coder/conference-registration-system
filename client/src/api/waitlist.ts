import { apiRequest } from './client';
import type { RegistrationItem, TicketTier, WaitlistEntry } from '../types/domain';

export async function listSessionWaitlist(sessionId: string): Promise<WaitlistEntry[]> {
  const data = await apiRequest<{ entries: WaitlistEntry[] }>(
    `/sessions/${sessionId}/waitlist`
  );
  return data.entries;
}

export async function addToWaitlist(
  sessionId: string,
  input: {
    attendeeName: string;
    attendeeEmail: string;
    ticketTier?: TicketTier;
    note?: string;
  }
): Promise<WaitlistEntry> {
  const data = await apiRequest<{ entry: WaitlistEntry }>(
    `/sessions/${sessionId}/waitlist`,
    {
      method: 'POST',
      body: input,
    }
  );
  return data.entry;
}

export async function promoteWaitlistEntry(
  entryId: string
): Promise<{ entry: WaitlistEntry; registration: RegistrationItem }> {
  return apiRequest<{ entry: WaitlistEntry; registration: RegistrationItem }>(
    `/waitlist/${entryId}/promote`,
    {
      method: 'POST',
    }
  );
}

export async function removeWaitlistEntry(
  entryId: string
): Promise<{ entry: WaitlistEntry }> {
  return apiRequest<{ entry: WaitlistEntry }>(`/waitlist/${entryId}`, {
    method: 'DELETE',
  });
}
