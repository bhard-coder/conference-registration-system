export type UserRole = 'ORGANIZER' | 'STAFF';

export type RegistrationStatus =
  | 'RESERVED'
  | 'CONFIRMED'
  | 'CHECKED_IN'
  | 'CANCELLED'
  | 'EXPIRED';

export type HistoryEntryType = 'CREATED' | 'STATUS_CHANGE' | 'NOTE';
export type ActorType = 'USER' | 'SYSTEM';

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

export interface SessionWithEvent extends SessionItem {
  event: {
    id: string;
    name: string;
    timezone: string;
    startDate: string;
    endDate: string;
    venue: string;
    isArchived: boolean;
  };
}

export interface SessionDetail extends SessionWithEvent {
  assignedStaff: User[];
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

export interface RegistrationItem {
  id: string;
  sessionId: string;
  attendeeName: string;
  attendeeEmail: string;
  status: RegistrationStatus;
  reservedAt: string;
  expiresAt: string;
  confirmedAt: string | null;
  checkedInAt: string | null;
  cancelledAt: string | null;
  expiredAt: string | null;
  createdAt: string;
  updatedAt: string;
  session?: {
    id: string;
    title: string;
    startTime: string;
    durationMinutes: number;
    location: string;
    capacity: number;
    event: {
      id: string;
      name: string;
      timezone: string;
      isArchived: boolean;
    };
  };
}

export interface RegistrationHistoryEntry {
  id: string;
  registrationId: string;
  entryType: HistoryEntryType;
  fromStatus: RegistrationStatus | null;
  toStatus: RegistrationStatus | null;
  note: string | null;
  actorId: string | null;
  actorType: ActorType;
  createdAt: string;
  actor: User | null;
}

export interface PaginatedRegistrations {
  items: RegistrationItem[];
  pagination: PaginationMeta;
}
