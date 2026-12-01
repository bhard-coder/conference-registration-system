export type UserRole = 'ORGANIZER' | 'STAFF';

export type RegistrationStatus =
  | 'RESERVED'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'CANCELLED'
  | 'EXPIRED';

export type CapacityAlertState = 'NONE' | 'ACTIVE' | 'DISMISSED';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}
