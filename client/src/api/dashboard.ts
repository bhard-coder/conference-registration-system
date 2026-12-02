import { apiRequest } from './client';
import type { DashboardData } from '../types/domain';

export async function getDashboard(): Promise<DashboardData> {
  return apiRequest<DashboardData>('/dashboard');
}
