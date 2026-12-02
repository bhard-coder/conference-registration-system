import { apiRequest } from './client';
import type { User, UserRole } from '../types/domain';

export async function listUsers(options?: {
  role?: UserRole;
  activeOnly?: boolean;
}): Promise<User[]> {
  const params = new URLSearchParams();
  if (options?.role) params.set('role', options.role);
  if (options?.activeOnly !== undefined) {
    params.set('activeOnly', String(options.activeOnly));
  }
  const qs = params.toString();
  const data = await apiRequest<{ users: User[] }>(`/users${qs ? `?${qs}` : ''}`);
  return data.users;
}

export async function createStaffUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<User> {
  const data = await apiRequest<{ user: User }>('/users', {
    method: 'POST',
    body: input,
  });
  return data.user;
}

export async function deactivateUser(userId: string): Promise<User> {
  const data = await apiRequest<{ user: User }>(`/users/${userId}/deactivate`, {
    method: 'PATCH',
  });
  return data.user;
}

export async function activateUser(userId: string): Promise<User> {
  const data = await apiRequest<{ user: User }>(`/users/${userId}/activate`, {
    method: 'PATCH',
  });
  return data.user;
}
