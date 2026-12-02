# Development Plan — Conference Registration Management System

This plan follows `AGENTS.md` (TypeScript across frontend and backend, strict client/server separation, Prisma migrations, one feature at a time, test every feature before advancing) and maps all 10 requirements in `docs/requirements.md` and the architectural decisions in `docs/architecture.md` into verifiable milestones.

---

## Phase 1: Project Scaffolding & Database Foundation

### Step 1.1 — Backend & Prisma Setup (`server/`)
- Initialize `server/` with TypeScript, Express, Prisma, Zod, `bcryptjs`, `jsonwebtoken`, `multer`, `csv-parse`, `node-cron`, Vitest, and Supertest.
- Configure environment schema (`DATABASE_URL`, `JWT_SECRET`, `RESERVATION_HOLD_MINUTES=30`, `EXPIRY_CRON_SCHEDULE=* * * * *`, `APP_TIMEZONE=UTC`, `SEED_ORGANIZER_EMAIL`, `SEED_ORGANIZER_PASSWORD`, `PORT`).
- Author `prisma/schema.prisma` with all models (`User`, `Event` including `timezone`, `Session`, `SessionStaffAssignment`, `Registration`, `RegistrationHistory`, `SessionCapacityAlert`) and `onDelete: Restrict` across all referenced FKs.
- Generate initial Prisma migration including custom PostgreSQL SQL:
  - Case-insensitive unique index `User_email_lower_idx` on `LOWER("email")`.
  - Partial unique index `Registration_session_email_active_idx` on `("sessionId", LOWER("attendeeEmail")) WHERE "status" IN ('RESERVED', 'CONFIRMED', 'CHECKED_IN')`.
  - Check constraints (`Event.endDate >= Event.startDate`, `Session.durationMinutes > 0`, `Session.capacity > 0`).
  - Trigger `registration_history_immutable` blocking `UPDATE` and `DELETE` on `"RegistrationHistory"`.
- Add Prisma `$extends` guard blocking `update`/`updateMany`/`upsert`/`delete`/`deleteMany` on `registrationHistory`.
- Create idempotent `prisma/seed.ts` seeding the initial `ORGANIZER` account (with bcrypt password hash).
- **Verification**: Apply migration cleanly, verify seed idempotency, and run DB tests proving `RegistrationHistory` rejects `UPDATE`/`DELETE` at both ORM and SQL trigger levels and `ON DELETE RESTRICT` blocks cascade deletes.

### Step 1.2 — Frontend Setup (`client/`)
- Initialize `client/` with Vite + React + TypeScript + React Router + Recharts.
- Implement typed API client (`Authorization: Bearer` header, normalized error handling, `401` session expiration handling).
- Build reusable UI primitives (`AppShell`, `LoadingState`, `ErrorState`, `EmptyState`, `StatusBadge`, `CapacityMeter`, `PaginationControls`, `ConfirmDialog`).
- **Verification**: TypeScript typecheck and Vite production build succeed.

---

## Phase 2: Accounts, Authentication & Server-Side RBAC (Req 1)

### Step 2.1 — Auth & Staff Provisioning API
- Implement `POST /api/auth/login` (`bcryptjs` verification + JWT) accepting optional `role` (`'ORGANIZER' | 'STAFF'`): when supplied by the Login UI role toggle, verify `user.role === role` on the server after credential validation and reject mismatches with `403 Forbidden` (never trusting or elevating the client-selected role). Implement `GET /api/auth/me`.
- Ensure no public registration/signup endpoint exists (Organizers provision Staff accounts; Staff cannot self-register or create accounts).
- Implement `authenticate` (reloading active `User` from DB) and `requireRole('ORGANIZER')` middleware.
- Implement Organizer-only user endpoints (`GET /api/users`, `POST /api/users` creating `STAFF` accounts only with bcrypt-hashed passwords, `PATCH /api/users/:id/deactivate` preventing self-deactivation and preventing deactivation of the last active `ORGANIZER` with `409 Conflict`).
- **Verification**: Integration tests verifying seeded Organizer login, normalized email login, Login role-toggle verification (`200` on matching role, `403` when an Organizer logs in with `role: 'STAFF'` or Staff logs in with `role: 'ORGANIZER'`), Organizer creating Check-in Staff (`STAFF` only, `passwordHash` never returned), no public signup route (`404`), `409` on deactivating last active Organizer, `401` on invalid/missing token or deactivated user, and `403` when Staff attempts to create users or change roles.

### Step 2.2 — Frontend Auth & Role-Aware Navigation
- Implement `LoginPage` with an **Organizer / Check-in Staff role toggle** wired to `POST /api/auth/login` backend role verification (and no public signup link), `AuthContext`, protected routes, `UsersPage` (Organizer-only staff creation/deactivation), and role-appropriate navigation shell.

---

## Phase 3: Events, Sessions, Timezone Validation & Staff Assignment (Req 2, 3, 5)

### Step 3.1 — Events API & UI
- Implement `Event` service + routes (`GET`, `POST`, `PATCH`, `archive`, `restore`), enforcing:
  - Validated IANA `Event.timezone`
  - Timezone-aware event boundary resolution and `endDate >= startDate`
  - Editing event dates/timezone cannot leave existing sessions outside `[startDate, endDate]` (`409 Conflict`)
  - Default exclusion of archived events (`includeArchived=true` opt-in for organizers; Staff see only non-archived events with assigned sessions).
- Build `EventsPage` (with archived toggle for organizers) and `EventFormModal` (with timezone selector).
- **Verification**: Integration tests for create, edit, IANA timezone validation, boundary checks across non-UTC timezones (e.g., late-evening local session inside multi-day event), archive/restore, default archived exclusion, and `403` for Staff mutations.

### Step 3.2 — Sessions & Staff Assignment API & UI
- Implement `Session` service + routes:
  - Create/edit under an event, validating `durationMinutes >= 1`, and checking local `startTime` and `sessionEndTime` calendar dates in `Event.timezone` against inclusive `Event.startDate` / `Event.endDate` (`DATE`).
  - Capacity edits acquire `Session` `FOR UPDATE`, reject reducing below occupied seats with `409 Conflict`, and recalculate `SessionCapacityAlert`.
  - Delete (`DELETE /api/sessions/:id`) rejects with **`409 Conflict`** if any registration exists; otherwise explicitly cleans up `SessionStaffAssignment` and `SessionCapacityAlert` and deletes the `Session`.
  - Staff assignment (`POST`/`DELETE /api/sessions/:id/staff`) for Organizers; `GET /api/sessions` and `GET /api/events/:eventId/sessions` returning all matching sessions for Organizers and assigned sessions only for Staff.
- Build `EventDetailPage` (sessions list formatted in `Event.timezone`, capacity meters, staff assignment panel) and `AssignedSessionsPage` for Staff.
- **Verification**: Integration tests covering `Event.timezone` session boundary checks, `409` on deleting session with registrations, `409` on reducing capacity below occupancy, and Staff isolation (`403` on unassigned sessions).

---

## Phase 4: Registration Lifecycle, Concurrency, Expiry & History (Req 4, 9)

### Step 4.1 — State Machine, Concurrency-Safe Booking & History API
- Implement pure `registrationStateMachine.ts` (`RESERVED → CONFIRMED → CHECKED_IN`, `RESERVED | CONFIRMED → CANCELLED`, `RESERVED → EXPIRED`; rejecting `RESERVED → CHECKED_IN`, `CHECKED_IN → CANCELLED`, and terminal transitions with descriptive errors).
- Implement `createRegistration` (`POST /api/sessions/:sessionId/registrations`) and `transitionRegistrationStatus` using strict **`Session` → `Registration` → `SessionCapacityAlert`** lock ordering inside `prisma.$transaction`:
  - **Both Organizers and assigned Check-in Staff** can register attendees, subject to server-enforced session access (`SessionStaffAssignment` + non-archived parent event check; `403` for unassigned Staff) and `Session`-locked capacity enforcement (`409` when full).
  - `createRegistration` stamps `expiresAt = reservedAt + RESERVATION_HOLD_MINUTES`, rejects active email duplicates (`409`) while allowing re-registration after `CANCELLED`/`EXPIRED`, checks capacity (`409`), writes `CREATED` history, and recalculates alert state.
  - `confirm` rejects `RESERVED` registrations whose `expiresAt <= NOW()` (`409`).
  - `cancel` writes `STATUS_CHANGE` history and recalculates alert state (clearing `ACTIVE`/`DISMISSED` → `NONE` if `occupied < capacity`).
- Implement `GET /api/registrations/:id/history` and `POST /api/registrations/:id/notes` (with `SessionStaffAssignment` check for Staff).
- **Verification**:
  - Unit tests for all valid/invalid state transitions and holding-window checks.
  - **Concurrency integration test**: Launch parallel `POST /registrations` requests (e.g., 10 concurrent bookings for 2 remaining seats) and verify exact capacity enforcement (`2` succeed, `8` get `409`).
  - Integration test confirming previously `CANCELLED`/`EXPIRED` emails can re-register while preserving prior history.
  - Integration test confirming Staff `403` on unassigned sessions and immutable timeline ordering.

### Step 4.2 — Deadlock-Safe Expiry Worker (`node-cron`)
- Implement `expireStaleReservations()` using the two-step `Session`-first lock strategy (non-locking candidate `sessionId` discovery, then per-session `Session` `FOR UPDATE` → expired `Registration` `FOR UPDATE` → `EXPIRED` update + `SYSTEM` history + alert recalculation).
- Wire `node-cron` in `server/src/jobs/expiryCron.ts` (startup run + scheduled tick).
- **Verification**:
  - Integration test expiring stale reservations, verifying `EXPIRED` status, `SYSTEM` history row, freed capacity, alert reset, idempotency across repeated runs, and zero deadlocks under concurrent booking + expiry execution.

---

## Phase 5: Server-Side Search, Pagination & Registration UI (Req 6, 4, 9)

### Step 5.1 — Registrations Query API
- Implement `GET /api/registrations` with server-side `search` (name/email), filters (`eventId`, `sessionId`, `status`), whitelisted sorting (`reservedAt`, `status`, `session`), role scoping, archived-event exclusion, and pagination (`totalItems`, `totalPages`).
- **Verification**: Integration tests for search, filters, sorting, pagination totals, and Staff visibility scoping.

### Step 5.2 — Registrations UI & Timeline Drawer
- Build `RegistrationsPage` (filters, search, server pagination, new registration modal, status transition actions driven by allowed transitions, inline error feedback, times formatted in `Event.timezone`).
- Build `RegistrationTimelineDrawer` displaying read-only chronological history + add-note form.

---

## Phase 6: Partial-Success Bulk CSV Import & Check-In Sheet Export (Req 7)

### Step 6.1 — CSV Import & Export API
- Implement `POST /api/sessions/:sessionId/registrations/import` (Organizer only):
  - Validate CSV headers (`name`, `email`).
  - Process rows in individual `Session`-locked transactions returning per-row `created`, `duplicate` (matching active registration or duplicate email within the same uploaded CSV; allowing previously `CANCELLED`/`EXPIRED` emails), or `rejected` (invalid data or session full) with explicit `reason`, preserving valid rows on partial failure.
- Implement `GET /api/sessions/:sessionId/registrations/export`:
  - Enforce Organizer or assigned Staff access (`403` for unassigned Staff).
  - Return RFC-4180 `text/csv` with formula-injection neutralization.
- **Verification**: Integration tests covering mixed valid/invalid/DB-active-duplicate/prior-cancelled-or-expired/in-file-duplicate/over-capacity CSVs, and export access control (`200` for Organizer & assigned Staff, `403` for unassigned Staff).

### Step 6.2 — CSV Import & Export UI
- Build `CsvImportModal` displaying summary counts and per-row outcomes, plus export action button on session views.

---

## Phase 7: At-Capacity Alerts & Reappearance (Req 10)

### Step 7.1 — Alerts API & Navigation Badge
- Implement `GET /api/alerts` returning active alerts + `activeCount` scoped by role (Organizers: all non-archived sessions; Staff: assigned non-archived sessions only).
- Implement `POST /api/alerts/:sessionId/dismiss` strictly for Organizers (`403 Forbidden` for Staff).
- **Verification**: Integration tests verifying:
  - Full alert lifecycle: fill to capacity (`ACTIVE`, badge +1) → Organizer dismisses (`DISMISSED`, badge -1) → cancel or expire (`NONE`) → fill to capacity again (`ACTIVE`, badge +1) → capacity increase (`NONE`) → capacity reduction to equal occupied (`ACTIVE`).
  - Role visibility & dismissal RBAC: Staff sees alerts/counts only for assigned sessions and receives `403` when attempting to dismiss.

### Step 7.2 — Alerts UI
- Build `AlertsPage` (showing Dismiss action only to Organizers) and live role-scoped alert count badge in navigation.

---

## Phase 8: Dashboard & Analytics (Req 8)

### Step 8.1 — Dashboard Aggregation API
- Implement `GET /api/dashboard` scoped by role (organization-wide non-archived for Organizers; assigned non-archived sessions only for Staff) using `APP_TIMEZONE` boundaries:
  - `sessionsToday`, `checkedInToday`, `expiredThisWeek`, `sessionsAtCapacity`
  - `byStatus`, `bySession`, `checkInsLast14Days` (zero-filled 14-day series)
  - `activeAlertCount` matching role-scoped visibility.
- **Verification**: Integration tests validating all headline metrics, `APP_TIMEZONE` day/week rollovers, 14-day zero-filled series, and Staff vs. Organizer scoping differences.

### Step 8.2 — Dashboard UI (Recharts)
- Build `DashboardPage` with responsive KPI cards and Recharts charts (`ResponsiveContainer`), loading/error/empty states.

---

## Phase 9: End-to-End Verification & Polish

- Run full backend unit + integration test suite (`vitest`) against PostgreSQL.
- Run frontend TypeScript check, Vitest component tests, and Vite build.
- Verify responsive UI across desktop and mobile viewports for both Organizer and Staff accounts.
- Review changed files and dependencies against `AGENTS.md`.
