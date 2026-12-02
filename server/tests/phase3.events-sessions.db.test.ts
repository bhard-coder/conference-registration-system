import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedInitialOrganizer } from '../prisma/seed.js';
import { createApp } from '../src/app.js';
import type { AppEnv } from '../src/config/env.js';
import type { AppPrismaClient } from '../src/lib/prisma.js';
import { prepareIsolatedTestSchema } from './helpers/testDb.js';

let prisma: AppPrismaClient;
let app: Express;

const ORG_EMAIL = 'organizer.phase3@conference.local';
const ORG_PASS = 'OrganizerPhase3Pass!';
const STAFF_EMAIL = 'staff.phase3@conference.local';
const STAFF_PASS = 'StaffPhase3Pass!';

describe('Phase 3 DB Integration — Events, Sessions, Timezones, Capacity & RBAC', () => {
  let orgToken = '';
  let orgId = '';
  let staffToken = '';
  let staffId = '';

  beforeAll(async () => {
    const setup = await prepareIsolatedTestSchema('phase3_events_test');
    prisma = setup.prisma;
    expect(setup.databaseName).toBe('conference_db_test');

    const env: AppEnv = {
      NODE_ENV: 'test',
      PORT: 4000,
      DATABASE_URL: setup.databaseUrl,
      JWT_SECRET: 'phase3-integration-jwt-secret-min-32-chars',
      JWT_EXPIRES_IN: '1h',
      CORS_ORIGIN: 'http://localhost:5173',
      RESERVATION_HOLD_MINUTES: 30,
      EXPIRY_CRON_SCHEDULE: '* * * * *',
      APP_TIMEZONE: 'UTC',
      SEED_ORGANIZER_NAME: 'Phase 3 Organizer',
      SEED_ORGANIZER_EMAIL: ORG_EMAIL,
      SEED_ORGANIZER_PASSWORD: ORG_PASS,
    };

    await seedInitialOrganizer(prisma, {
      name: env.SEED_ORGANIZER_NAME,
      email: ORG_EMAIL,
      password: ORG_PASS,
    });

    app = createApp({ prisma, env });

    const orgLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: ORG_EMAIL, password: ORG_PASS });
    orgToken = orgLogin.body.token;
    orgId = orgLogin.body.user.id;

    const createStaff = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ name: 'Phase 3 Staff', email: STAFF_EMAIL, password: STAFF_PASS });
    staffId = createStaff.body.user.id;

    const staffLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: STAFF_EMAIL, password: STAFF_PASS });
    staffToken = staffLogin.body.token;
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('supports Event CRUD, archive/restore, timezone/date validation, and Staff restrictions', async () => {
    // Reject invalid timezone and reversed date range
    const badTz = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Bad TZ Event',
        description: 'Desc',
        timezone: 'Not/A_Zone',
        startDate: '2026-07-01',
        endDate: '2026-07-02',
        venue: 'Hall 1',
      });
    expect(badTz.status).toBe(400);

    const badDates = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Bad Dates Event',
        description: 'Desc',
        timezone: 'America/New_York',
        startDate: '2026-07-05',
        endDate: '2026-07-04',
        venue: 'Hall 1',
      });
    expect(badDates.status).toBe(400);

    // Staff cannot create events
    const staffCreate = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        name: 'Staff Event',
        description: 'Desc',
        timezone: 'UTC',
        startDate: '2026-07-01',
        endDate: '2026-07-02',
        venue: 'Hall 1',
      });
    expect(staffCreate.status).toBe(403);

    // Organizer creates event
    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Annual Tech Summit',
        description: 'Multi-day summit',
        timezone: 'America/New_York',
        startDate: '2026-06-15',
        endDate: '2026-06-16',
        venue: 'Convention Center',
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.event.startDate).toBe('2026-06-15');
    expect(createRes.body.event.endDate).toBe('2026-06-16');
    expect(createRes.body.event.timezone).toBe('America/New_York');
    const eventId = createRes.body.event.id as string;

    // Staff cannot edit/archive/restore events
    expect(
      (
        await request(app)
          .patch(`/api/events/${eventId}`)
          .set('Authorization', `Bearer ${staffToken}`)
          .send({ venue: 'Hack' })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/events/${eventId}/archive`)
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(403);

    // Organizer edits event
    const editRes = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ venue: 'Grand Convention Center' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.event.venue).toBe('Grand Convention Center');

    // Archive hides event from default GET /api/events, visible with includeArchived=true
    const archiveRes = await request(app)
      .patch(`/api/events/${eventId}/archive`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(archiveRes.status).toBe(200);
    expect(archiveRes.body.event.isArchived).toBe(true);

    const defaultList = await request(app)
      .get('/api/events')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(defaultList.body.events.some((e: { id: string }) => e.id === eventId)).toBe(false);

    const withArchived = await request(app)
      .get('/api/events?includeArchived=true')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(withArchived.body.events.some((e: { id: string }) => e.id === eventId)).toBe(true);

    const archivedOnly = await request(app)
      .get('/api/events?archivedOnly=true')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(archivedOnly.status).toBe(200);
    expect(archivedOnly.body.events.some((e: { id: string }) => e.id === eventId)).toBe(true);
    expect(archivedOnly.body.events.every((e: { isArchived: boolean }) => e.isArchived)).toBe(true);

    // Restore makes event visible in default list and removes it from archivedOnly list
    const restoreRes = await request(app)
      .patch(`/api/events/${eventId}/restore`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(restoreRes.status).toBe(200);
    expect(restoreRes.body.event.isArchived).toBe(false);

    const archivedOnlyAfterRestore = await request(app)
      .get('/api/events?archivedOnly=true')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(
      archivedOnlyAfterRestore.body.events.some((e: { id: string }) => e.id === eventId)
    ).toBe(false);
  });

  it('enforces Session date boundaries, capacity reduction guard, deletion guard, and Staff assignment scoping', async () => {
    const evRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'NY Workshop',
        description: 'Workshops',
        timezone: 'America/New_York',
        startDate: '2026-06-15',
        endDate: '2026-06-15',
        venue: 'Pier 27',
      });
    const eventId = evRes.body.event.id as string;

    // Session outside event dates (June 16 local in NY) -> 400
    const outOfBounds = await request(app)
      .post(`/api/events/${eventId}/sessions`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Next Day Session',
        startTime: '2026-06-16T09:00:00-04:00',
        durationMinutes: 60,
        location: 'Room B',
        capacity: 10,
      });
    expect(outOfBounds.status).toBe(400);

    // Late evening June 15 local in NY (2026-06-16T02:00:00Z = 22:00 EDT June 15) -> 201!
    const validEvening = await request(app)
      .post(`/api/events/${eventId}/sessions`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Evening Lightning Talks',
        startTime: '2026-06-16T02:00:00Z',
        durationMinutes: 60,
        location: 'Room A',
        capacity: 5,
      });
    expect(validEvening.status).toBe(201);
    const sessionAId = validEvening.body.session.id as string;

    // Create a second empty session
    const secondSessionRes = await request(app)
      .post(`/api/events/${eventId}/sessions`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Morning Kickoff',
        startTime: '2026-06-15T09:00:00-04:00',
        durationMinutes: 60,
        location: 'Main Stage',
        capacity: 20,
      });
    expect(secondSessionRes.status).toBe(201);
    const sessionBId = secondSessionRes.body.session.id as string;

    // Shrinking event dates to exclude existing sessions -> 409
    const shrinkEvent = await request(app)
      .patch(`/api/events/${eventId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ startDate: '2026-06-14', endDate: '2026-06-14' });
    expect(shrinkEvent.status).toBe(409);

    // Staff cannot create, update, or delete sessions
    expect(
      (
        await request(app)
          .post(`/api/events/${eventId}/sessions`)
          .set('Authorization', `Bearer ${staffToken}`)
          .send({
            title: 'Staff Session',
            startTime: '2026-06-15T11:00:00-04:00',
            durationMinutes: 30,
            location: 'Room C',
            capacity: 10,
          })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/sessions/${sessionAId}`)
          .set('Authorization', `Bearer ${staffToken}`)
          .send({ capacity: 99 })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .delete(`/api/sessions/${sessionBId}`)
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(403);

    // Unassigned Staff is blocked from event, event sessions, and session detail (403)
    expect(
      (
        await request(app)
          .get(`/api/events/${eventId}`)
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/events/${eventId}/sessions`)
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/sessions/${sessionAId}`)
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(403);

    // Assign Staff to Session A only
    await prisma.sessionStaffAssignment.create({
      data: {
        sessionId: sessionAId,
        userId: staffId,
        assignedById: orgId,
      },
    });

    // Staff sees ONLY Session A in GET /api/events/:eventId/sessions and GET /api/events/:id
    const staffEventSessions = await request(app)
      .get(`/api/events/${eventId}/sessions`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffEventSessions.status).toBe(200);
    expect(staffEventSessions.body.sessions).toHaveLength(1);
    expect(staffEventSessions.body.sessions[0].id).toBe(sessionAId);

    const staffSessionDetail = await request(app)
      .get(`/api/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffSessionDetail.status).toBe(200);
    expect(staffSessionDetail.body.session.id).toBe(sessionAId);

    expect(
      (
        await request(app)
          .get(`/api/sessions/${sessionBId}`)
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(403);

    // Seed 3 active registrations on Session A (capacity 5)
    for (let i = 1; i <= 3; i += 1) {
      await prisma.registration.create({
        data: {
          sessionId: sessionAId,
          attendeeName: `Attendee ${i}`,
          attendeeEmail: `attendee${i}@example.com`,
          status: i === 1 ? 'CONFIRMED' : 'RESERVED',
          expiresAt: new Date(Date.now() + 30 * 60_000),
          createdById: orgId,
        },
      });
    }

    // Cannot reduce Session A capacity below 3 occupied seats -> 409
    const reduceBelow = await request(app)
      .patch(`/api/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ capacity: 2 });
    expect(reduceBelow.status).toBe(409);

    // Reducing capacity to equal occupied seats (3) succeeds and sets alert ACTIVE
    const reduceEqual = await request(app)
      .patch(`/api/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ capacity: 3 });
    expect(reduceEqual.status).toBe(200);
    expect(reduceEqual.body.session.occupiedSeats).toBe(3);
    expect(reduceEqual.body.session.remainingSeats).toBe(0);
    expect(reduceEqual.body.session.capacityAlert.state).toBe('ACTIVE');

    // Increasing capacity to 6 resets alert to NONE
    const increaseCap = await request(app)
      .patch(`/api/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ capacity: 6 });
    expect(increaseCap.status).toBe(200);
    expect(increaseCap.body.session.capacityAlert.state).toBe('NONE');

    // Deleting Session A (has registrations) fails with 409
    const deleteWithRegs = await request(app)
      .delete(`/api/sessions/${sessionAId}`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(deleteWithRegs.status).toBe(409);

    // Deleting Session B (0 registrations) succeeds with 204
    const deleteEmpty = await request(app)
      .delete(`/api/sessions/${sessionBId}`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(deleteEmpty.status).toBe(204);

    // Archiving event blocks Staff access to its sessions (403) while Organizer still sees them
    await request(app)
      .patch(`/api/events/${eventId}/archive`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(
      (
        await request(app)
          .get(`/api/events/${eventId}/sessions`)
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/events/${eventId}/sessions`)
          .set('Authorization', `Bearer ${orgToken}`)
      ).status
    ).toBe(200);
  });
});
