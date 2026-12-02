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

export type TicketTier =
  | 'SESSION_ONLY'
  | 'SESSION_WITH_QA'
  | 'SESSION_QA_AND_FOOD';

export type WaitlistStatus = 'WAITING' | 'PROMOTED' | 'REMOVED';

export interface AssignedSessionSummary {
  id: string;
  title: string;
  startTime: string;
  eventId: string;
  eventName: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  assignedSessions?: AssignedSessionSummary[];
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
  reservationHoldMinutes?: number | null;
  effectiveReservationHoldMinutes?: number;
  occupiedSeats: number;
  remainingSeats: number;
  waitlistCount?: number;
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
  reservationHoldMinutes?: number | null;
}

export type UpdateSessionInput = Partial<CreateSessionInput>;

export interface RegistrationItem {
  id: string;
  sessionId: string;
  attendeeName: string;
  attendeeEmail: string;
  ticketTier?: TicketTier;
  ticketPriceInr?: number;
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

export interface WaitlistEntry {
  id: string;
  sessionId: string;
  attendeeName: string;
  attendeeEmail: string;
  ticketTier: TicketTier;
  ticketPriceInr: number;
  note: string | null;
  status: WaitlistStatus;
  promotedRegistrationId: string | null;
  promotedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type CsvImportOutcome = 'created' | 'duplicate' | 'rejected';

export interface CsvImportRowResult {
  rowNumber: number;
  name: string;
  email: string;
  outcome: CsvImportOutcome;
  reason?: string;
  registrationId?: string;
  ticketTier?: TicketTier;
  ticketPriceInr?: number;
}

export interface CsvImportResult {
  summary: {
    totalRows: number;
    createdCount: number;
    duplicateCount: number;
    rejectedCount: number;
  };
  rows: CsvImportRowResult[];
}

export interface CapacityAlertItem {
  sessionId: string;
  state: CapacityAlertState;
  triggeredAt: string | null;
  occupiedSeats: number;
  session: {
    id: string;
    title: string;
    startTime: string;
    location: string;
    capacity: number;
    event: {
      id: string;
      name: string;
      timezone: string;
    };
  };
}

export interface AlertsResponse {
  activeCount: number;
  alerts: CapacityAlertItem[];
}

export interface DashboardData {
  timezone: string;
  kpis: {
    sessionsToday: number;
    checkedInToday: number;
    expiredThisWeek: number;
    sessionsAtCapacity: number;
  };
  activeAlertCount: number;
  byStatus: Record<RegistrationStatus, number>;
  bySession: Array<{
    sessionId: string;
    title: string;
    eventId: string;
    eventName: string;
    capacity: number;
    reserved: number;
    confirmed: number;
    checkedIn: number;
    cancelled: number;
    expired: number;
    occupied: number;
    remaining: number;
  }>;
  checkInsLast14Days: Array<{
    date: string;
    count: number;
  }>;
}
