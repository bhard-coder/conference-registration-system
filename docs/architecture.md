# System Architecture — Conference Registration Management System

## 1. Overview & Architectural Principles

The Conference Registration Management System is a decoupled client–server web application written in **TypeScript** across both the React SPA (`client/`) and the Node.js/Express REST API (`server/`).

Core invariants enforced by the architecture:
- **Server as single source of truth**: Authentication, role-based authorization, session assignment checks, capacity limits, timezone-aware date/time validation, and registration state transitions are enforced exclusively on the server.
- **Deadlock-free zero-overbooking guarantee**: Every operation affecting session occupancy or capacity acquires the parent `Session` row lock first (`SELECT ... FOR UPDATE`), followed by `Registration` and `SessionCapacityAlert`, inside ACID PostgreSQL transactions.
- **Strict referential & audit integrity**: All foreign keys referencing users, events, sessions, and registrations use `ON DELETE RESTRICT` (no silent cascade deletion). `RegistrationHistory` is strictly append-only at the API, Prisma ORM, and PostgreSQL trigger levels.
- **Modular separation**: Routes parse and validate requests, middleware handles JWT authentication and RBAC, services own transactions and domain rules, and pure domain modules hold state-machine and validation logic.

---

## 2. Technology Stack (Approved)

| Layer | Technology | Role & Architectural Notes |
| --- | --- | --- |
| Frontend | React + Vite (TypeScript) | Component-driven SPA in `client/`, strictly separated from `server/`. |
| Charts | Recharts | Declarative responsive visualizations for dashboard metrics (Requirement 8). |
| Backend | Node.js + Express (TypeScript) | REST API with Zod validation, JWT auth, RBAC middleware, and CSV upload/export (`multer`, `csv-parse`). |
| Database | PostgreSQL | Provides `SELECT ... FOR UPDATE`, partial unique indexes for active registrations, `ON DELETE RESTRICT` integrity, and `BEFORE UPDATE OR DELETE` immutability triggers. |
| ORM | Prisma ORM | Schema-driven migrations (`prisma migrate`). Capacity locking and batch expiry use `prisma.$queryRaw` inside `prisma.$transaction`; partial unique indexes and triggers are defined in Prisma SQL migrations. |
| Auth | JWT (`jsonwebtoken`) + `bcrypt` (`bcryptjs`) | Stateless bearer auth with bcrypt password hashing. `authenticate` reloads the active `User` record on each request so role changes or deactivations apply immediately. |
| Scheduler | `node-cron` | Triggers idempotent reservation expiry sweeps every minute (`* * * * *`), using the same `Session`-first lock order as interactive booking operations. |

---

## 3. High-Level Directory Structure

```text
conference-registration-system/
├── AGENTS.md
├── docs/
│   ├── requirements.md
│   ├── architecture.md
│   └── development-plan.md
├── client/                         # React + Vite + TypeScript SPA
│   ├── src/
│   │   ├── api/                    # Typed HTTP client & endpoint wrappers
│   │   ├── components/             # Reusable UI (DataTable, StatusBadge, Modal, Pagination, States)
│   │   ├── context/                # AuthContext (token, current user, role helpers)
│   │   ├── pages/                  # Role-aware views (Dashboard, Events, EventDetail, Registrations, Alerts, Users)
│   │   └── utils/                  # Event-timezone date/time & status formatting
│   └── package.json
└── server/                         # Node.js + Express + Prisma + TypeScript API
    ├── prisma/
    │   ├── schema.prisma
    │   ├── migrations/             # Includes custom SQL for partial unique index & immutability trigger
    │   └── seed.ts                 # Idempotent seed for initial Organizer account
    ├── src/
    │   ├── config/                 # Env validation (JWT_SECRET, RESERVATION_HOLD_MINUTES, APP_TIMEZONE, etc.)
    │   ├── domain/                 # Pure rules (registrationStateMachine.ts, dateValidation.ts, csvValidation.ts)
    │   ├── middleware/             # authenticate.ts, authorize.ts, validate.ts, errorHandler.ts
    │   ├── routes/                 # Thin Express routers
    │   ├── services/               # Transactional services (registration, alert, expiry, csv, dashboard, session, event)
    │   ├── jobs/                   # expiryCron.ts
    │   ├── app.ts
    │   └── index.ts
    └── package.json
```

---

## 4. Database Schema & Integrity Design (PostgreSQL + Prisma)

### Referential Integrity Policy (No Cascade Deletion)
To prevent silent destruction of referenced users, sessions, registrations, or audit history:
- **All foreign keys** referencing `User`, `Event`, `Session`, and `Registration` use `onDelete: Restrict`.
- Users are never hard-deleted once created/referenced; accounts are deactivated via `isActive = false`.
- **Session deletion policy**: `DELETE /api/sessions/:id` is rejected with **HTTP `409 Conflict`** if any registration exists for that session (regardless of status, including `CANCELLED` or `EXPIRED`), because deleting the session would either destroy immutable `RegistrationHistory` or violate referential integrity. Only sessions with zero registrations can be deleted (the deletion transaction explicitly removes the session's `SessionStaffAssignment` and `SessionCapacityAlert` rows before deleting the `Session`). Historical sessions with registrations remain preserved and can be hidden from default views by archiving their parent `Event`.

### Proposed Prisma Schema (`server/prisma/schema.prisma`)

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum UserRole {
  ORGANIZER
  STAFF
}

enum RegistrationStatus {
  RESERVED
  CONFIRMED
  CHECKED_IN
  CANCELLED
  EXPIRED
}

enum HistoryEntryType {
  CREATED
  STATUS_CHANGE
  NOTE
}

enum ActorType {
  USER
  SYSTEM
}

enum CapacityAlertState {
  NONE
  ACTIVE
  DISMISSED
}

model User {
  id           String   @id @default(uuid()) @db.Uuid
  email        String   @unique
  name         String
  passwordHash String
  role         UserRole
  isActive     Boolean  @default(true)
  createdAt    DateTime @default(now()) @db.Timestamptz(6)
  updatedAt    DateTime @updatedAt @db.Timestamptz(6)

  staffAssignments       SessionStaffAssignment[] @relation("StaffAssignee")
  grantedAssignments     SessionStaffAssignment[] @relation("StaffAssigner")
  createdRegistrations   Registration[]           @relation("RegistrationCreator")
  historyEntries         RegistrationHistory[]    @relation("HistoryActor")
  dismissedAlerts        SessionCapacityAlert[]   @relation("AlertDismisser")
}

model Event {
  id          String    @id @default(uuid()) @db.Uuid
  name        String
  description String    @db.Text
  timezone    String    // Validated IANA timezone (e.g., "America/New_York", "UTC")
  startDate   DateTime  @db.Date // Inclusive local calendar start date in Event.timezone
  endDate     DateTime  @db.Date // Inclusive local calendar end date in Event.timezone
  venue       String
  isArchived  Boolean   @default(false)
  archivedAt  DateTime? @db.Timestamptz(6)
  createdAt   DateTime  @default(now()) @db.Timestamptz(6)
  updatedAt   DateTime  @updatedAt @db.Timestamptz(6)

  sessions Session[]

  @@index([isArchived])
}

model Session {
  id              String   @id @default(uuid()) @db.Uuid
  eventId         String   @db.Uuid
  title           String
  startTime       DateTime @db.Timestamptz(6) // Stored in UTC; validated & displayed using Event.timezone
  durationMinutes Int
  location        String
  capacity        Int
  createdAt       DateTime @default(now()) @db.Timestamptz(6)
  updatedAt       DateTime @updatedAt @db.Timestamptz(6)

  event            Event                    @relation(fields: [eventId], references: [id], onDelete: Restrict)
  staffAssignments SessionStaffAssignment[]
  registrations    Registration[]
  capacityAlert    SessionCapacityAlert?

  @@index([eventId])
  @@index([startTime])
}

model SessionStaffAssignment {
  id           String   @id @default(uuid()) @db.Uuid
  sessionId    String   @db.Uuid
  userId       String   @db.Uuid
  assignedById String   @db.Uuid
  assignedAt   DateTime @default(now()) @db.Timestamptz(6)

  session    Session @relation(fields: [sessionId], references: [id], onDelete: Restrict)
  user       User    @relation("StaffAssignee", fields: [userId], references: [id], onDelete: Restrict)
  assignedBy User    @relation("StaffAssigner", fields: [assignedById], references: [id], onDelete: Restrict)

  @@unique([sessionId, userId])
  @@index([userId])
}

model Registration {
  id            String             @id @default(uuid()) @db.Uuid
  sessionId     String             @db.Uuid
  attendeeName  String
  attendeeEmail String
  status        RegistrationStatus @default(RESERVED)
  reservedAt    DateTime           @default(now()) @db.Timestamptz(6)
  expiresAt     DateTime           @db.Timestamptz(6)
  confirmedAt   DateTime?          @db.Timestamptz(6)
  checkedInAt   DateTime?          @db.Timestamptz(6)
  cancelledAt   DateTime?          @db.Timestamptz(6)
  expiredAt     DateTime?          @db.Timestamptz(6)
  createdById   String?            @db.Uuid
  createdAt     DateTime           @default(now()) @db.Timestamptz(6)
  updatedAt     DateTime           @updatedAt @db.Timestamptz(6)

  session   Session               @relation(fields: [sessionId], references: [id], onDelete: Restrict)
  createdBy User?                 @relation("RegistrationCreator", fields: [createdById], references: [id], onDelete: Restrict)
  history   RegistrationHistory[]

  @@index([sessionId, status])
  @@index([status, expiresAt])
  @@index([reservedAt])
  @@index([checkedInAt])
  @@index([expiredAt])
}

model RegistrationHistory {
  id             String              @id @default(uuid()) @db.Uuid
  registrationId String              @db.Uuid
  entryType      HistoryEntryType
  fromStatus     RegistrationStatus?
  toStatus       RegistrationStatus?
  note           String?             @db.Text
  actorId        String?             @db.Uuid
  actorType      ActorType
  createdAt      DateTime            @default(now()) @db.Timestamptz(6)

  registration Registration @relation(fields: [registrationId], references: [id], onDelete: Restrict)
  actor        User?        @relation("HistoryActor", fields: [actorId], references: [id], onDelete: Restrict)

  @@index([registrationId, createdAt])
}

model SessionCapacityAlert {
  sessionId     String             @id @db.Uuid
  state         CapacityAlertState @default(NONE)
  triggeredAt   DateTime?          @db.Timestamptz(6)
  dismissedAt   DateTime?          @db.Timestamptz(6)
  dismissedById String?            @db.Uuid
  updatedAt     DateTime           @updatedAt @db.Timestamptz(6)

  session     Session @relation(fields: [sessionId], references: [id], onDelete: Restrict)
  dismissedBy User?   @relation("AlertDismisser", fields: [dismissedById], references: [id], onDelete: Restrict)

  @@index([state])
}
```

### Custom Migration SQL (Constraints, Partial Index & Immutability Trigger)
Included directly in the initial Prisma SQL migration:
1. **Case-insensitive unique user email index** (defense-in-depth alongside application-level `trim().toLowerCase()` normalization):
   ```sql
   CREATE UNIQUE INDEX "User_email_lower_idx"
   ON "User" (LOWER("email"));
   ```
2. **Partial unique index for active registrations**:
   ```sql
   CREATE UNIQUE INDEX "Registration_session_email_active_idx"
   ON "Registration" ("sessionId", LOWER("attendeeEmail"))
   WHERE "status" IN ('RESERVED', 'CONFIRMED', 'CHECKED_IN');
   ```
3. **Database-level check constraints**:
   - `Event`: `CHECK ("endDate" >= "startDate")`
   - `Session`: `CHECK ("durationMinutes" > 0 AND "capacity" > 0)`
4. **Append-only trigger on `"RegistrationHistory"`**:
   ```sql
   CREATE OR REPLACE FUNCTION prevent_registration_history_mutation()
   RETURNS TRIGGER AS $$
   BEGIN
     RAISE EXCEPTION 'RegistrationHistory records are immutable and cannot be modified or deleted';
   END;
   $$ LANGUAGE plpgsql;

   CREATE TRIGGER registration_history_immutable
   BEFORE UPDATE OR DELETE ON "RegistrationHistory"
   FOR EACH ROW
   EXECUTE FUNCTION prevent_registration_history_mutation();
   ```

---

## 5. Approved Technical Designs

### 5.1 Account Provisioning, Email Normalization & Password Security
- **No public registration**: There is no self-service signup endpoint (`/api/auth/register` does not exist). Organizers provision Staff accounts; Staff cannot create accounts or change roles.
- **Login role toggle with backend role verification**: `POST /api/auth/login` accepts `{ email, password, role? }`. After authenticating email/password and confirming `isActive`, if `role` (`'ORGANIZER' | 'STAFF'`) is provided by the Login UI role toggle, the server verifies `user.role === role` and rejects any mismatch with `403 Forbidden` (never trusting or elevating the client-selected role).
- **Initial Organizer seed**: `prisma/seed.ts` idempotently seeds an initial `ORGANIZER` account (`SEED_ORGANIZER_EMAIL` and `SEED_ORGANIZER_PASSWORD` from environment configuration; production deployments must supply strong secrets via environment variables).
- **Staff account creation & Organizer protection**:
  - Only authenticated `ORGANIZER` users can call `POST /api/users` to create **`STAFF` (Check-in Staff)** accounts; `POST /api/users` strictly enforces `role: 'STAFF'` and cannot grant `ORGANIZER` privileges.
  - `STAFF` users cannot create accounts, deactivate accounts, or modify roles (`403 Forbidden`).
  - `PATCH /api/users/:id/deactivate` toggles `isActive = false` without deleting referenced `User` rows, **rejects self-deactivation**, and **rejects deactivating the last remaining active `ORGANIZER` (`409 Conflict`)**.
- **Email normalization**: Every user email and attendee email is normalized via `email.trim().toLowerCase()` before validation, lookup, comparison, and database persistence.
- **Password storage & projection**: Passwords are hashed using bcrypt (`bcryptjs`, cost factor >= 10) before storage and verified on `POST /api/auth/login`. `passwordHash` is explicitly excluded from all Prisma selects and API responses.

### 5.2 Concurrent Capacity Operations & Lock Ordering
Occupied capacity is defined as `COUNT(*)` of registrations in `RESERVED`, `CONFIRMED`, or `CHECKED_IN` status.

To prevent both **overbooking** and **deadlocks**, **every transaction that reads or mutates session occupancy or capacity** follows one strict global lock hierarchy:
1. **`Session` row first** (`SELECT ... FROM "Session" WHERE id = $1 FOR UPDATE`; if multiple sessions, ordered by `id ASC`)
2. **`Registration` row(s) second** (`FOR UPDATE`, ordered by `id ASC` when locking multiple)
3. **`SessionCapacityAlert` row third** (updated/upserted after occupancy recalculation)

Operations following this lock hierarchy:
- **Registration creation** (single booking and each valid CSV import row): locks `Session`, verifies parent `Event.isArchived === false`, checks active duplicate email, counts occupied seats, rejects with `409 Conflict` if `occupied >= capacity`, inserts `Registration` (`expiresAt = reservedAt + RESERVATION_HOLD_MINUTES`), inserts `CREATED` history, recalculates alert state.
- **Registration status transitions (`confirm`, `check-in`, `cancel`)**: resolves `sessionId` via lightweight read, then inside `prisma.$transaction` locks `Session` first and `Registration` second, validates transition rules and expiry timestamp, updates `Registration`, appends `STATUS_CHANGE` history, and recalculates alert state.
- **Automatic reservation expiry**: locks `Session` first, locks expired `RESERVED` registrations for that session second, marks them `EXPIRED`, appends `SYSTEM` history, and recalculates alert state.
- **Session capacity edits (`PATCH /api/sessions/:id`)**: locks `Session`, counts current occupied seats, **rejects reducing `capacity` below current occupied registrations with HTTP `409 Conflict`**, updates `capacity`, and recalculates alert state.

### 5.3 Server-Side Role-Based Authorization Matrix

| Capability | Organizer | Check-in Staff | Server Enforcement |
| --- | --- | --- | --- |
| Login / View own profile | Allowed | Allowed | `POST /api/auth/login`, `GET /api/auth/me` |
| Create Check-in Staff accounts / list staff / deactivate user | Allowed | Forbidden (`403`) | `requireRole('ORGANIZER')` |
| Change user roles / Public signup | Not exposed | Not exposed | No endpoint exists |
| Create / edit / archive / restore Events | Allowed | Forbidden (`403`) | `requireRole('ORGANIZER')` |
| Create / edit / delete Sessions & edit capacity | Allowed | Forbidden (`403`) | `requireRole('ORGANIZER')` |
| Assign / unassign staff to Sessions | Allowed | Forbidden (`403`) | `requireRole('ORGANIZER')` |
| View Sessions & Events | All (non-archived by default) | Assigned sessions & their non-archived events only | Server `WHERE` scope / `403` on unassigned detail |
| Create / Confirm / Check-in / Cancel / Add Notes on Registrations | Any non-archived session | Assigned non-archived sessions only | `SessionStaffAssignment` check inside service (`403`) |
| Search / filter / paginate Registrations | All visible sessions | Assigned sessions only | Server `WHERE` scope |
| Bulk CSV Import | Allowed (any non-archived session) | Forbidden (`403`) | `requireRole('ORGANIZER')` |
| Export Session Check-in CSV | Any session | Assigned sessions only | `SessionStaffAssignment` check (`403`) |
| View Dashboard Metrics | Organization-wide (non-archived) | Assigned non-archived sessions only | Role-scoped aggregations |
| View Capacity Alerts & Navigation Alert Count | All non-archived sessions | Assigned non-archived sessions only | Role-scoped query (`WHERE`) |
| Dismiss Capacity Alerts | Allowed | Forbidden (`403`) | `requireRole('ORGANIZER')` |

### 5.4 Centralized Registration State Transitions
`server/src/domain/registrationStateMachine.ts` enforces the transition rules:
- `RESERVED → CONFIRMED` (Organizer / Assigned Staff; rejected with `409` if `expiresAt <= NOW()`)
- `RESERVED → CANCELLED` (Organizer / Assigned Staff)
- `RESERVED → EXPIRED` (System expiry worker only)
- `CONFIRMED → CHECKED_IN` (Organizer / Assigned Staff)
- `CONFIRMED → CANCELLED` (Organizer / Assigned Staff)
- **Explicitly rejected (`400`/`409` with explanatory message)**:
  - `RESERVED → CHECKED_IN` ("Reservation must be confirmed before check-in.")
  - `CHECKED_IN → CANCELLED` ("Checked-in registrations cannot be cancelled.")
  - Any move out of `CHECKED_IN`, `CANCELLED`, or `EXPIRED` ("Registration is in terminal status ...")
  - Same-status transitions.

### 5.5 Reservation Holding Window & Deadlock-Safe Expiry Worker (`node-cron`)
- `RESERVATION_HOLD_MINUTES` is read from environment config (validated positive integer, default `30`).
- Every `RESERVED` registration stores `expiresAt = new Date(reservedAt.getTime() + RESERVATION_HOLD_MINUTES * 60_000)`.
- `expireStaleReservations()` runs on startup and every minute via `node-cron`:
  1. **Discovery query (no locks held)**:
     ```sql
     SELECT DISTINCT "sessionId"
     FROM "Registration"
     WHERE status = 'RESERVED' AND "expiresAt" <= NOW()
     ORDER BY "sessionId" ASC
     LIMIT 50;
     ```
  2. **Per-session atomic sweep (`prisma.$transaction`)**:
     - Lock `Session` row (`FOR UPDATE`) **first**.
     - Lock expired `RESERVED` rows for that session (`FOR UPDATE`, ordered by `id ASC`) **second**.
     - If 0 rows are returned, commit cleanly (idempotent no-op).
     - Otherwise, mark matched rows `EXPIRED` (`expiredAt = NOW()`), insert `SYSTEM` `RegistrationHistory` rows, recount occupied seats, and recalculate `SessionCapacityAlert`.
  3. Repeat while batches remain.

### 5.6 Immutable Registration History
Enforced across three layers:
1. **API layer**: Expose only `GET /api/registrations/:id/history` and `POST /api/registrations/:id/notes`. No `PUT`, `PATCH`, or `DELETE` endpoints exist.
2. **Application / ORM layer**: Prisma `$extends` client middleware blocks `update`, `updateMany`, `upsert`, `delete`, and `deleteMany` on `registrationHistory`.
3. **Database layer**: PostgreSQL `BEFORE UPDATE OR DELETE` trigger on `"RegistrationHistory"` raises an exception, and `onDelete: Restrict` prevents cascade deletion.

### 5.7 Capacity Alert Recalculation, Visibility & Reappearance
A helper `recalculateSessionAlert(tx, sessionId, capacity)` runs inside the `Session`-locked transaction after **every** occupancy change (`createRegistration`, CSV import row, `cancel`, `expire`) and capacity change (`PATCH /api/sessions/:id`):
- Count `occupied = COUNT(*)` where `status IN ('RESERVED', 'CONFIRMED', 'CHECKED_IN')`.
- If `occupied >= capacity`:
  - If `alert.state === 'NONE'`, transition to `'ACTIVE'` (`triggeredAt = NOW()`, `dismissedAt = null`, `dismissedById = null`).
  - If `'ACTIVE'` or `'DISMISSED'`, leave unchanged.
- If `occupied < capacity`:
  - Transition `'ACTIVE'` or `'DISMISSED'` → `'NONE'` (clears prior dismissal).
- **Visibility & Dismissal**:
  - `GET /api/alerts` returns `{ activeCount, alerts }` for non-archived events: Organizers see all active alerts; Check-in Staff see active alerts **only for their assigned sessions**.
  - `POST /api/alerts/:sessionId/dismiss` is strictly **Organizer-only** (`403` for Staff).
  - Dashboard `sessionsAtCapacity` / navigation alert badge counts respect the same role-based visibility scope.

### 5.8 Server-Side Search, Filtering, Sorting & Pagination
`GET /api/registrations` executes all work in PostgreSQL:
- Role scope: Staff restricted to `session.staffAssignments.some(userId = req.user.id)` and `event.isArchived = false`; Organizers see non-archived events by default (`includeArchived=true` opt-in).
- Text search (`search`): case-insensitive match across `attendeeName` OR `attendeeEmail`.
- Filters: `eventId`, `sessionId`, `status` (single or comma-separated).
- Sorting (`sortBy`, `sortOrder`): whitelisted to `reservedAt`, `status`, `session`.
- Pagination (`page >= 1`, `1 <= pageSize <= 100`): snapshot-consistent `findMany` + `count` returning `{ items, pagination: { page, pageSize, totalItems, totalPages } }`.

### 5.9 CSV Duplicate Semantics, Partial-Success Import & Export
- **Duplicate semantics (Implementation Interpretation)**:
  - `docs/requirements.md` states that a CSV row is *"counted as a duplicate if that email is already registered for the session"* without explicitly specifying whether previously `CANCELLED` or `EXPIRED` registrations count as duplicates.
  - **Adopted interpretation**: An email (normalized via `trim().toLowerCase()`) is considered "already registered for the session" if and only if an **active** registration (`status IN ('RESERVED', 'CONFIRMED', 'CHECKED_IN')`) exists for `(sessionId, email)`.
  - Previously `CANCELLED` or `EXPIRED` registrations do **not** block re-registration; attendees whose reservation lapsed or was cancelled can reserve a seat again, creating a new `Registration` record while keeping the prior record and its immutable history intact.
  - This active-registration rule is enforced consistently across: (1) single registration creation (`409 Conflict`), (2) CSV bulk import (`duplicate` row outcome), and (3) the PostgreSQL partial unique index.
- **Within-file duplicates & partial success (`POST /api/sessions/:sessionId/registrations/import`, Organizer only)**:
  - Each CSV row executes in its own `Session`-locked transaction.
  - Because each created row commits immediately, a repeated normalized email later in the **same uploaded CSV file** is detected as `duplicate`—never creating duplicate active rows.
  - Invalid rows (missing `name`, invalid `email`, or session full) are returned as `rejected` with an explicit `reason`, while valid rows still succeed (`created`).
- **CSV Export (`GET /api/sessions/:sessionId/registrations/export`)**:
  - Accessible to Organizers (any session) and Check-in Staff (assigned sessions only; `403` otherwise).
  - Returns RFC-4180 `text/csv` with spreadsheet formula-injection neutralization (`=`, `+`, `-`, `@` prefixed with `'`).

### 5.10 Event Timezone, Session Validation & Dashboard Reporting Timezone
- **Event calendar dates & `Event.timezone`**:
  - `Event.startDate` and `Event.endDate` are stored as PostgreSQL `DATE` (`YYYY-MM-DD`) because they represent inclusive calendar dates in the event's venue timezone, avoiding ambiguous `23:59:59 UTC` conversions.
  - Every `Event` stores a validated IANA timezone string (`Event.timezone`, e.g., `America/New_York`, `Asia/Kolkata`, `UTC`), validated on the server via `Intl.DateTimeFormat`.
  - `Session.startTime` is stored in PostgreSQL as UTC `TIMESTAMPTZ` (parsed from ISO-8601 inputs with explicit offset or `Z`).
  - **Session boundary validation**: Using `Event.timezone` via `Intl.DateTimeFormat`, the server projects both `session.startTime` and `sessionEndTime` (`startTime + durationMinutes * 60_000`, using `sessionEndTime - 1ms` when a session ends cleanly at `00:00:00.000` local midnight so a session ending at midnight on `endDate` stays valid) to local `YYYY-MM-DD` calendar dates and validates:
    - `durationMinutes` is an integer `1 <= durationMinutes <= 1440`
    - `startLocalDate >= event.startDate` AND `endLocalDate <= event.endDate` (`400 Bad Request` otherwise).
  - **Editing Event dates or timezone**: Re-validates all existing sessions of that event against the updated `[startDate, endDate]` in `Event.timezone` (`409 Conflict` if any existing session would fall outside).
  - The frontend formats and displays session start/end times in the parent `Event.timezone`.
- **Organization dashboard timezone (`APP_TIMEZONE`)**:
  - `APP_TIMEZONE` environment variable (validated IANA timezone, default `'UTC'`) defines the organization-level reporting calendar boundaries for `sessionsToday`, `checkedInToday`, `expiredThisWeek` (current ISO week Monday `00:00` in `APP_TIMEZONE` through now), and `checkInsLast14Days` (14 consecutive local calendar days in `APP_TIMEZONE` ending today).
  - `GET /api/dashboard` returns all four headline KPIs (`sessionsToday`, `checkedInToday`, `expiredThisWeek`, `sessionsAtCapacity`), registration breakdowns by status (`byStatus`) and by session (`bySession`), daily check-ins for the previous 14 days (`checkInsLast14Days`), and role-scoped `activeAlertCount`.

---

## 6. REST API Endpoint Inventory

All endpoints under `/api` (except `/api/health` and `/api/auth/login`) require a valid JWT (`401 Unauthorized` if missing, invalid, expired, or user deactivated).

### Health & Authentication
- `GET /api/health` — Public health check.
- `POST /api/auth/login` — Public. Authenticate with `{ email, password, role? }`; if `role` is provided by the Login UI toggle, verifies `user.role === role` (`403 Forbidden` on mismatch) and returns `{ token, user }`.
- `GET /api/auth/me` — Authenticated. Returns current user profile & role.

### Users (Organizer Only)
- `GET /api/users` — Organizer. List users (filterable by `?role=STAFF&activeOnly=true`).
- `POST /api/users` — Organizer. Provision a new `STAFF` account (`{ name, email, password }`).
- `PATCH /api/users/:id/deactivate` — Organizer. Deactivate a user account (`isActive = false`; cannot deactivate self).

### Events
- `GET /api/events` — Authenticated. Organizers see all non-archived events (`?includeArchived=true` optional); Staff see only non-archived events that have at least one session assigned to them.
- `POST /api/events` — Organizer. Create event (`{ name, description, timezone, startDate, endDate, venue }`).
- `GET /api/events/:id` — Authenticated. Event details + visible sessions (Organizers see all; Staff see assigned sessions only, `403` if staff has no assigned session in event).
- `PATCH /api/events/:id` — Organizer. Edit event metadata/dates/timezone (`409` if updated bounds exclude existing sessions).
- `PATCH /api/events/:id/archive` — Organizer. Archive event.
- `PATCH /api/events/:id/restore` — Organizer. Restore archived event.

### Sessions & Staff Assignments
- `GET /api/sessions` — Authenticated. Organizers see all sessions in non-archived events (`?eventId=&includeArchived=`); Staff see only sessions assigned to them in non-archived events.
- `GET /api/events/:eventId/sessions` — Authenticated. Organizers see all sessions for `:eventId` (non-archived by default, or archived with `?includeArchived=true`); Staff see only sessions in `:eventId` assigned to them (non-archived event only; `403` if unassigned to any session in that event or if archived).
- `POST /api/events/:eventId/sessions` — Organizer. Create session under event (validates capacity `>= 1`, duration `>= 1`, within inclusive event dates in `Event.timezone`).
- `GET /api/sessions/:id` — Authenticated. Session details, occupancy counts, alert state, and assigned staff (Staff `403` if unassigned).
- `PATCH /api/sessions/:id` — Organizer. Update session details or capacity (`409` if reducing capacity below occupied seats or outside event bounds; recalculates alert).
- `DELETE /api/sessions/:id` — Organizer. Delete session (`409 Conflict` if any registration exists).
- `POST /api/sessions/:id/staff` — Organizer. Assign check-in staff user (`{ userId }`) to session.
- `DELETE /api/sessions/:id/staff/:userId` — Organizer. Remove staff assignment from session.

### Registrations & History
- `GET /api/registrations` — Authenticated. Server-side search (`search`), filters (`eventId`, `sessionId`, `status`, `includeArchived`), sort (`sortBy`, `sortOrder`), and pagination (`page`, `pageSize`), scoped to visible sessions.
- `POST /api/sessions/:sessionId/registrations` — Organizer or Assigned Staff (`403` if unassigned). Reserve a seat (`RESERVED`).
- `POST /api/registrations/:id/confirm` — Organizer or Assigned Staff (`403` if unassigned). Transition `RESERVED → CONFIRMED`.
- `POST /api/registrations/:id/check-in` — Organizer or Assigned Staff (`403` if unassigned). Transition `CONFIRMED → CHECKED_IN`.
- `POST /api/registrations/:id/cancel` — Organizer or Assigned Staff (`403` if unassigned). Transition `RESERVED | CONFIRMED → CANCELLED`.
- `GET /api/registrations/:id/history` — Organizer or Assigned Staff (`403` if unassigned). Chronological immutable timeline.
- `POST /api/registrations/:id/notes` — Organizer or Assigned Staff (`403` if unassigned). Append a `NOTE` history entry.
- `POST /api/sessions/:sessionId/registrations/import` — Organizer only (`403` for Staff). Bulk CSV import with partial-success per-row report.
- `GET /api/sessions/:sessionId/registrations/export` — Organizer or Assigned Staff (`403` if unassigned). Download check-in sheet CSV.

### Dashboard & Alerts
- `GET /api/dashboard` — Authenticated. Role-scoped KPIs (`sessionsToday`, `checkedInToday`, `expiredThisWeek`, `sessionsAtCapacity`), `byStatus`, `bySession`, `checkInsLast14Days`, and `activeAlertCount` using `APP_TIMEZONE`.
- `GET /api/alerts` — Authenticated. Active capacity alerts + `activeCount` for non-archived events (Organizers: all; Staff: assigned sessions only).
- `POST /api/alerts/:sessionId/dismiss` — Organizer only (`403` for Staff). Dismiss an `ACTIVE` capacity alert.
