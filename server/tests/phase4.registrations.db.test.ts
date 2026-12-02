import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedInitialOrganizer } from '../prisma/seed.js';
import { createApp } from '../src/app.js';
import type { AppEnv } from '../src/config/env.js';
import type { AppPrismaClient } from '../src/lib/prisma.js';
import { expireStaleReservations } from '../src/services/expiryService.js';
import { prepareIsolatedTestSchema } from './helpers/testDb.js';

let prisma: AppPrismaClient;
let app: Express;

const ORG_EMAIL = 'organizer.phase4@conference.local';
const ORG_PASS = 'OrganizerPhase4Pass!';
const STAFF_EMAIL = 'staff.phase4@conference.local';
const STAFF_PASS = 'StaffPhase4Pass!';

describe('Phase 4 DB Integration — Registrations, Concurrency, State Machine, Expiry & History', () => {
  let orgToken = '';
  let staffToken = '';
  let staffId = '';
  let eventId = '';
  let assignedSessionId = '';
  let unassignedSessionId = '';

  beforeAll(async () => {
    const setup = await prepareIsolatedTestSchema('phase4_registrations_test');
    prisma = setup.prisma;
    expect(setup.databaseName).toBe('conference_db_test');

    const env: AppEnv = {
      NODE_ENV: 'test',
      PORT: 4000,
      DATABASE_URL: setup.databaseUrl,
      JWT_SECRET: 'phase4-integration-jwt-secret-min-32-chars',
      JWT_EXPIRES_IN: '1h',
      CORS_ORIGIN: 'http://localhost:5173',
      RESERVATION_HOLD_MINUTES: 30,
      EXPIRY_CRON_SCHEDULE: '* * * * *',
      APP_TIMEZONE: 'UTC',
      SEED_ORGANIZER_NAME: 'Phase 4 Organizer',
      SEED_ORGANIZER_EMAIL: ORG_EMAIL,
      SEED_ORGANIZER_PASSWORD: ORG_PASS,
    };

    await seedInitialOrganizer(prisma, {
      name: env.SEED_ORGANIZER_NAME,
      email: ORG_EMAIL,
      password: ORG_PASS,
    });

    app = createApp({ prisma, env });

    // Verify login role toggle validation
    const orgMismatch = await request(app)
      .post('/api/auth/login')
      .send({ email: ORG_EMAIL, password: ORG_PASS, role: 'STAFF' });
    expect(orgMismatch.status).toBe(403);

    const orgLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: ORG_EMAIL, password: ORG_PASS, role: 'ORGANIZER' });
    expect(orgLogin.status).toBe(200);
    orgToken = orgLogin.body.token;

    const createStaff = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ name: 'Phase 4 Staff', email: STAFF_EMAIL, password: STAFF_PASS });
    expect(createStaff.status).toBe(201);
    staffId = createStaff.body.user.id;

    const staffMismatch = await request(app)
      .post('/api/auth/login')
      .send({ email: STAFF_EMAIL, password: STAFF_PASS, role: 'ORGANIZER' });
    expect(staffMismatch.status).toBe(403);

    const staffLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: STAFF_EMAIL, password: STAFF_PASS, role: 'STAFF' });
    expect(staffLogin.status).toBe(200);
    staffToken = staffLogin.body.token;

    // Seed Event + two Sessions
    const evRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Phase 4 Conference',
        description: 'Concurrency and lifecycle test',
        timezone: 'UTC',
        startDate: '2026-08-01',
        endDate: '2026-08-02',
        venue: 'Hall A',
      });
    eventId = evRes.body.event.id;

    const s1 = await request(app)
      .post(`/api/events/${eventId}/sessions`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Concurrent Track',
        startTime: '2026-08-01T10:00:00Z',
        durationMinutes: 60,
        location: 'Room 101',
        capacity: 2,
      });
    assignedSessionId = s1.body.session.id;

    const s2 = await request(app)
      .post(`/api/events/${eventId}/sessions`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Organizer Only Track',
        startTime: '2026-08-01T12:00:00Z',
        durationMinutes: 60,
        location: 'Room 202',
        capacity: 5,
      });
    unassignedSessionId = s2.body.session.id;

    // Staff cannot assign themselves -> 403
    const staffAssignAttempt = await request(app)
      .post(`/api/sessions/${assignedSessionId}/staff`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ userId: staffId });
    expect(staffAssignAttempt.status).toBe(403);

    // Organizer assigns Staff to assignedSessionId
    const assignRes = await request(app)
      .post(`/api/sessions/${assignedSessionId}/staff`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ userId: staffId });
    expect(assignRes.status).toBe(201);
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('prevents concurrent overbooking under parallel requests and blocks active duplicate emails', async () => {
    const attempts = Array.from({ length: 8 }, (_, idx) =>
      request(app)
        .post(`/api/sessions/${assignedSessionId}/registrations`)
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          attendeeName: `Concurrent User ${idx}`,
          attendeeEmail: `concurrent${idx}@example.com`,
        })
    );

    const results = await Promise.all(attempts);
    const created = results.filter((r) => r.status === 201);
    const rejected = results.filter((r) => r.status === 409);

    expect(created).toHaveLength(2);
    expect(rejected).toHaveLength(6);

    const sessionRes = await request(app)
      .get(`/api/sessions/${assignedSessionId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(sessionRes.status).toBe(200);
    expect(sessionRes.body.session.occupiedSeats).toBe(2);
    expect(sessionRes.body.session.remainingSeats).toBe(0);
    expect(sessionRes.body.session.capacityAlert.state).toBe('ACTIVE');

    // Duplicate active email (case-insensitive) fails with 409 even on capacity-available session
    const first = await request(app)
      .post(`/api/sessions/${unassignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        attendeeName: 'Alice',
        attendeeEmail: '  Alice@Example.COM ',
      });
    expect(first.status).toBe(201);
    expect(first.body.registration.attendeeEmail).toBe('alice@example.com');

    const dup = await request(app)
      .post(`/api/sessions/${unassignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        attendeeName: 'Alice Again',
        attendeeEmail: 'alice@example.com',
      });
    expect(dup.status).toBe(409);
  });

  it('enforces state machine, immutable history, role scoping, expiry idempotency, and re-registration after terminal free states', async () => {
    // Staff is blocked from unassignedSessionId -> 403
    const staffUnassignedBook = await request(app)
      .post(`/api/sessions/${unassignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        attendeeName: 'Unauthorized Attempt',
        attendeeEmail: 'unauth-book@example.com',
      });
    expect(staffUnassignedBook.status).toBe(403);

    // Get the two registrations currently on assignedSessionId
    const staffList = await request(app)
      .get(`/api/registrations?sessionId=${assignedSessionId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffList.status).toBe(200);
    expect(staffList.body.items).toHaveLength(2);
    expect(staffList.body.pagination.totalItems).toBe(2);

    const regAId = staffList.body.items[0].id as string;
    const regBId = staffList.body.items[1].id as string;
    const regBEmail = staffList.body.items[1].attendeeEmail as string;

    // Illegal: RESERVED -> CHECKED_IN must fail with 409
    const skipConfirm = await request(app)
      .post(`/api/registrations/${regAId}/check-in`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({});
    expect(skipConfirm.status).toBe(409);
    expect(skipConfirm.body.error.message).toMatch(/confirmed first/i);

    // Valid: RESERVED -> CONFIRMED -> CHECKED_IN
    const confirmA = await request(app)
      .post(`/api/registrations/${regAId}/confirm`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ note: 'Confirmed by phone' });
    expect(confirmA.status).toBe(200);
    expect(confirmA.body.registration.status).toBe('CONFIRMED');

    const checkInA = await request(app)
      .post(`/api/registrations/${regAId}/check-in`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ note: 'Arrived at front desk' });
    expect(checkInA.status).toBe(200);
    expect(checkInA.body.registration.status).toBe('CHECKED_IN');

    // Illegal: CHECKED_IN -> CANCELLED must fail with 409
    const cancelCheckedIn = await request(app)
      .post(`/api/registrations/${regAId}/cancel`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({});
    expect(cancelCheckedIn.status).toBe(409);
    expect(cancelCheckedIn.body.error.message).toMatch(/CHECKED_IN/i);

    // Add standalone note & verify immutable history timeline
    const noteRes = await request(app)
      .post(`/api/registrations/${regAId}/notes`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ note: 'Badge printed' });
    expect(noteRes.status).toBe(201);

    const historyRes = await request(app)
      .get(`/api/registrations/${regAId}/history`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(historyRes.status).toBe(200);
    expect(historyRes.body.history).toHaveLength(4);
    expect(historyRes.body.history.map((h: { entryType: string }) => h.entryType)).toEqual([
      'CREATED',
      'STATUS_CHANGE',
      'STATUS_CHANGE',
      'NOTE',
    ]);

    // DB trigger still rejects UPDATE/DELETE on RegistrationHistory
    const histId = historyRes.body.history[0].id as string;
    await expect(
      prisma.$executeRaw`UPDATE "RegistrationHistory" SET note = 'hacked' WHERE id = ${histId}::uuid`
    ).rejects.toThrow(/immutable/i);

    // Valid: RESERVED -> CANCELLED frees 1 seat and resets alert to NONE
    const cancelB = await request(app)
      .post(`/api/registrations/${regBId}/cancel`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({});
    expect(cancelB.status).toBe(200);
    expect(cancelB.body.registration.status).toBe('CANCELLED');

    // Cancelled email can re-register!
    const rebookB = await request(app)
      .post(`/api/sessions/${assignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        attendeeName: 'Rebooked User',
        attendeeEmail: regBEmail,
      });
    expect(rebookB.status).toBe(201);
    const rebookId = rebookB.body.registration.id as string;

    // Backdate expiresAt to simulate holding window lapse
    await prisma.registration.update({
      where: { id: rebookId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    // Confirming an expired RESERVED registration fails with 409
    const confirmExpired = await request(app)
      .post(`/api/registrations/${rebookId}/confirm`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({});
    expect(confirmExpired.status).toBe(409);

    // Run idempotent expiry sweep
    const sweep1 = await expireStaleReservations(prisma, new Date());
    expect(sweep1.expiredCount).toBe(1);
    expect(sweep1.affectedSessionIds).toContain(assignedSessionId);

    // Second run is an idempotent no-op
    const sweep2 = await expireStaleReservations(prisma, new Date());
    expect(sweep2.expiredCount).toBe(0);

    const expiredHistory = await request(app)
      .get(`/api/registrations/${rebookId}/history`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(expiredHistory.body.history[1].toStatus).toBe('EXPIRED');
    expect(expiredHistory.body.history[1].actorType).toBe('SYSTEM');

    // Capacity alert reset to NONE after expiry freed seat
    const afterExpirySession = await request(app)
      .get(`/api/sessions/${assignedSessionId}`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(afterExpirySession.body.session.occupiedSeats).toBe(1);
    expect(afterExpirySession.body.session.capacityAlert.state).toBe('NONE');

    // Server-side search + role isolation
    const staffSearchAll = await request(app)
      .get('/api/registrations?search=alice')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffSearchAll.status).toBe(200);
    // Alice was registered in unassignedSessionId, so Staff sees 0 matches
    expect(staffSearchAll.body.items).toHaveLength(0);

    const orgSearchAlice = await request(app)
      .get('/api/registrations?search=alice')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(orgSearchAlice.status).toBe(200);
    expect(orgSearchAlice.body.items).toHaveLength(1);

    // Custom per-session reservation hold window (Organizer-only)
    const staffHoldPatch = await request(app)
      .patch(`/api/sessions/${assignedSessionId}`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ reservationHoldMinutes: 10 });
    expect(staffHoldPatch.status).toBe(403);

    const invalidHoldPatch = await request(app)
      .patch(`/api/sessions/${assignedSessionId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ reservationHoldMinutes: 0 });
    expect(invalidHoldPatch.status).toBe(400);

    const setHoldRes = await request(app)
      .patch(`/api/sessions/${assignedSessionId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ reservationHoldMinutes: 5 });
    expect(setHoldRes.status).toBe(200);
    expect(setHoldRes.body.session.reservationHoldMinutes).toBe(5);
    expect(setHoldRes.body.session.effectiveReservationHoldMinutes).toBe(5);

    const customRegRes = await request(app)
      .post(`/api/sessions/${assignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        attendeeName: 'Custom Hold Guest',
        attendeeEmail: 'custom.hold@example.com',
      });
    expect(customRegRes.status).toBe(201);
    const customReservedAt = new Date(customRegRes.body.registration.reservedAt).getTime();
    const customExpiresAt = new Date(customRegRes.body.registration.expiresAt).getTime();
    expect(customExpiresAt - customReservedAt).toBe(5 * 60_000);

    const clearHoldRes = await request(app)
      .patch(`/api/sessions/${assignedSessionId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ reservationHoldMinutes: null });
    expect(clearHoldRes.status).toBe(200);
    expect(clearHoldRes.body.session.reservationHoldMinutes).toBeNull();
    expect(clearHoldRes.body.session.effectiveReservationHoldMinutes).toBe(30);

    await request(app)
      .post(`/api/registrations/${customRegRes.body.registration.id}/cancel`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({});

    const defaultRegRes = await request(app)
      .post(`/api/sessions/${assignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        attendeeName: 'Default Hold Guest',
        attendeeEmail: 'default.hold@example.com',
      });
    expect(defaultRegRes.status).toBe(201);
    expect(defaultRegRes.body.registration.ticketTier).toBe('SESSION_ONLY');
    expect(defaultRegRes.body.registration.ticketPriceInr).toBe(100);
    const defaultReservedAt = new Date(defaultRegRes.body.registration.reservedAt).getTime();
    const defaultExpiresAt = new Date(defaultRegRes.body.registration.expiresAt).getTime();
    expect(defaultExpiresAt - defaultReservedAt).toBe(30 * 60_000);

    // Ticket tiers: Rs. 200 (SESSION_WITH_QA), Rs. 300 (SESSION_QA_AND_FOOD), invalid rejected (400)
    const invalidTierRes = await request(app)
      .post(`/api/sessions/${assignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        attendeeName: 'Bad Tier',
        attendeeEmail: 'bad.tier@example.com',
        ticketTier: 'VIP_INVALID',
      });
    expect(invalidTierRes.status).toBe(400);

    await request(app)
      .post(`/api/registrations/${defaultRegRes.body.registration.id}/cancel`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({});

    const qaTierRes = await request(app)
      .post(`/api/sessions/${assignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        attendeeName: 'QA Guest',
        attendeeEmail: 'qa.guest@example.com',
        ticketTier: 'SESSION_WITH_QA',
      });
    expect(qaTierRes.status).toBe(201);
    expect(qaTierRes.body.registration.ticketTier).toBe('SESSION_WITH_QA');
    expect(qaTierRes.body.registration.ticketPriceInr).toBe(200);

    await request(app)
      .post(`/api/registrations/${qaTierRes.body.registration.id}/cancel`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({});

    const foodTierRes = await request(app)
      .post(`/api/sessions/${assignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        attendeeName: 'Food Guest',
        attendeeEmail: 'food.guest@example.com',
        ticketTier: 'SESSION_QA_AND_FOOD',
      });
    expect(foodTierRes.status).toBe(201);
    expect(foodTierRes.body.registration.ticketTier).toBe('SESSION_QA_AND_FOOD');
    expect(foodTierRes.body.registration.ticketPriceInr).toBe(300);
  });
});
