import { apiRequest } from './client';
import type { AlertsResponse } from '../types/domain';

export async function listAlerts(): Promise<AlertsResponse> {
  return apiRequest<AlertsResponse>('/alerts');
}

export async function dismissAlert(sessionId: string): Promise<void> {
  await apiRequest(`/alerts/${sessionId}/dismiss`, {
    method: 'POST',
  });
}
