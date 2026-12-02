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

export interface SessionItem {
  id: string;
  eventId: string;
  title: string;
  startTime: string;
  durationMinutes: number;
  location: string;
  capacity: number;
  occupiedSeats: number;
  remainingSeats: number;
  capacityAlert: {
    state: CapacityAlertState;
    triggeredAt: string | null;
    dismissedAt: string | null;
  } | null;
  createdAt: string;
  updatedAt: string;
}

export interface EventItem {
  id: string;
  name: string;
  description: string;
  timezone: string;
  startDate: string;
  endDate: string;
  venue: string;
  isArchived: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  sessionCount?: number;
}

export interface EventDetail extends EventItem {
  sessions: SessionItem[];
}

export interface CreateEventInput {
  name: string;
  description: string;
  timezone: string;
  startDate: string;
  endDate: string;
  venue: string;
}

export type UpdateEventInput = Partial<CreateEventInput>;

export interface CreateSessionInput {
  title: string;
  startTime: string;
  durationMinutes: number;
  location: string;
  capacity: number;
}

export type UpdateSessionInput = Partial<CreateSessionInput>;
