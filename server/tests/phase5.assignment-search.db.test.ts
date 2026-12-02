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

const ORG_EMAIL = 'organizer.phase5@conference.local';
const ORG_PASS = 'OrganizerPhase5Pass!';
const STAFF_A_EMAIL = 'staffa.phase5@conference.local';
const STAFF_B_EMAIL = 'staffb.phase5@conference.local';
const STAFF_PASS = 'StaffPhase5Pass!';

describe('Phase 5 DB Integration — Staff Assignment & Advanced Registration Listing', () => {
  let orgToken = '';
  let orgId = '';
  let staffAToken = '';
  let staffAId = '';
  let staffBToken = '';
  let staffBId = '';

  let event1Id = '';
  let event2Id = '';
  let session1AId = ''; // Beta Track (Event 1) - staffA + staffB
  let session1BId = ''; // Alpha Track (Event 1) - unassigned initially
  let session2AId = ''; // Gamma Track (Event 2) - staffA

  beforeAll(async () => {
    const setup = await prepareIsolatedTestSchema('phase5_assignment_search_test');
    prisma = setup.prisma;
    expect(setup.databaseName).toBe('conference_db_test');

    const env: AppEnv = {
      NODE_ENV: 'test',
      PORT: 4000,
      DATABASE_URL: setup.databaseUrl,
      JWT_SECRET: 'phase5-integration-jwt-secret-min-32-chars',
      JWT_EXPIRES_IN: '1h',
      CORS_ORIGIN: 'http://localhost:5173',
      RESERVATION_HOLD_MINUTES: 30,
      EXPIRY_CRON_SCHEDULE: '* * * * *',
      APP_TIMEZONE: 'UTC',
      SEED_ORGANIZER_NAME: 'Phase 5 Organizer',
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
      .send({ email: ORG_EMAIL, password: ORG_PASS, role: 'ORGANIZER' });
    orgToken = orgLogin.body.token;
    orgId = orgLogin.body.user.id;

    const createA = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ name: 'Staff Alpha', email: STAFF_A_EMAIL, password: STAFF_PASS });
    staffAId = createA.body.user.id;

    const createB = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ name: 'Staff Beta', email: STAFF_B_EMAIL, password: STAFF_PASS });
    staffBId = createB.body.user.id;

    staffAToken = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: STAFF_A_EMAIL, password: STAFF_PASS, role: 'STAFF' })
    ).body.token;

    staffBToken = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: STAFF_B_EMAIL, password: STAFF_PASS, role: 'STAFF' })
    ).body.token;

    const ev1 = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Spring Summit',
        description: 'Event 1',
        timezone: 'UTC',
        startDate: '2026-09-01',
        endDate: '2026-09-02',
        venue: 'Hall 1',
      });
    event1Id = ev1.body.event.id;

    const ev2 = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Autumn Forum',
        description: 'Event 2',
        timezone: 'UTC',
        startDate: '2026-10-01',
        endDate: '2026-10-02',
        venue: 'Hall 2',
      });
    event2Id = ev2.body.event.id;

    session1AId = (
      await request(app)
        .post(`/api/events/${event1Id}/sessions`)
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          title: 'Beta Track',
          startTime: '2026-09-01T10:00:00Z',
          durationMinutes: 60,
          location: 'Room 1',
          capacity: 20,
        })
    ).body.session.id;

    session1BId = (
      await request(app)
        .post(`/api/events/${event1Id}/sessions`)
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          title: 'Alpha Track',
          startTime: '2026-09-01T12:00:00Z',
          durationMinutes: 60,
          location: 'Room 2',
          capacity: 20,
        })
    ).body.session.id;

    session2AId = (
      await request(app)
        .post(`/api/events/${event2Id}/sessions`)
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          title: 'Gamma Track',
          startTime: '2026-10-01T09:00:00Z',
          durationMinutes: 60,
          location: 'Room 3',
          capacity: 20,
        })
    ).body.session.id;
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('enforces multi-staff/multi-session assignment, duplicate protection, unassignment, and Staff RBAC', async () => {
    // Unauthenticated requests return 401
    expect((await request(app).get('/api/sessions')).status).toBe(401);
    expect((await request(app).get(`/api/sessions/${session1AId}/staff`)).status).toBe(401);
    expect((await request(app).get('/api/registrations')).status).toBe(401);

    // Staff cannot assign or unassign staff (403)
    expect(
      (
        await request(app)
          .post(`/api/sessions/${session1AId}/staff`)
          .set('Authorization', `Bearer ${staffAToken}`)
          .send({ userId: staffBId })
      ).status
    ).toBe(403);

    // Organizer cannot assign an ORGANIZER user (400)
    expect(
      (
        await request(app)
          .post(`/api/sessions/${session1AId}/staff`)
          .set('Authorization', `Bearer ${orgToken}`)
          .send({ userId: orgId })
      ).status
    ).toBe(400);

    // Assign multiple Staff (staffA and staffB) to session1AId
    expect(
      (
        await request(app)
          .post(`/api/sessions/${session1AId}/staff`)
          .set('Authorization', `Bearer ${orgToken}`)
          .send({ userId: staffAId })
      ).status
    ).toBe(201);
    expect(
      (
        await request(app)
          .post(`/api/sessions/${session1AId}/staff`)
          .set('Authorization', `Bearer ${orgToken}`)
          .send({ userId: staffBId })
      ).status
    ).toBe(201);

    // Duplicate assignment returns 409
    expect(
      (
        await request(app)
          .post(`/api/sessions/${session1AId}/staff`)
          .set('Authorization', `Bearer ${orgToken}`)
          .send({ userId: staffAId })
      ).status
    ).toBe(409);

    // Assign staffA to a second session across a different event (session2AId)
    expect(
      (
        await request(app)
          .post(`/api/sessions/${session2AId}/staff`)
          .set('Authorization', `Bearer ${orgToken}`)
          .send({ userId: staffAId })
      ).status
    ).toBe(201);

    // GET /api/sessions/:id/staff lists both staff without passwordHash
    const staffListRes = await request(app)
      .get(`/api/sessions/${session1AId}/staff`)
      .set('Authorization', `Bearer ${staffAToken}`);
    expect(staffListRes.status).toBe(200);
    expect(staffListRes.body.staff).toHaveLength(2);
    for (const s of staffListRes.body.staff) {
      expect(s.passwordHash).toBeUndefined();
    }

    // Staff sees only assigned sessions in GET /api/sessions
    const staffASessions = await request(app)
      .get('/api/sessions')
      .set('Authorization', `Bearer ${staffAToken}`);
    expect(staffASessions.status).toBe(200);
    expect(staffASessions.body.sessions.map((s: { id: string }) => s.id).sort()).toEqual(
      [session1AId, session2AId].sort()
    );

    const staffBSessions = await request(app)
      .get('/api/sessions')
      .set('Authorization', `Bearer ${staffBToken}`);
    expect(staffBSessions.status).toBe(200);
    expect(staffBSessions.body.sessions.map((s: { id: string }) => s.id)).toEqual([
      session1AId,
    ]);

    // GET /api/users includes allotted active sessions without exposing passwordHash
    const usersBeforeUnassign = await request(app)
      .get('/api/users?role=STAFF')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(usersBeforeUnassign.status).toBe(200);
    const listedStaffA = usersBeforeUnassign.body.users.find(
      (u: { id: string }) => u.id === staffAId
    );
    const listedStaffB = usersBeforeUnassign.body.users.find(
      (u: { id: string }) => u.id === staffBId
    );
    expect(listedStaffA.passwordHash).toBeUndefined();
    expect(
      listedStaffA.assignedSessions.map((s: { id: string }) => s.id).sort()
    ).toEqual([session1AId, session2AId].sort());
    expect(listedStaffA.assignedSessions[0]).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        title: expect.any(String),
        eventId: expect.any(String),
        eventName: expect.any(String),
      })
    );
    expect(
      listedStaffB.assignedSessions.map((s: { id: string }) => s.id)
    ).toEqual([session1AId]);

    // StaffA cannot access unassigned session1BId (403)
    expect(
      (
        await request(app)
          .get(`/api/sessions/${session1BId}`)
          .set('Authorization', `Bearer ${staffAToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/sessions/${session1BId}/staff`)
          .set('Authorization', `Bearer ${staffAToken}`)
      ).status
    ).toBe(403);

    // Staff cannot remove other Staff (403)
    expect(
      (
        await request(app)
          .delete(`/api/sessions/${session1AId}/staff/${staffBId}`)
          .set('Authorization', `Bearer ${staffAToken}`)
      ).status
    ).toBe(403);

    // Organizer removes staffB from session1AId -> staffB immediately loses access
    expect(
      (
        await request(app)
          .delete(`/api/sessions/${session1AId}/staff/${staffBId}`)
          .set('Authorization', `Bearer ${orgToken}`)
      ).status
    ).toBe(204);

    const usersAfterUnassign = await request(app)
      .get('/api/users?role=STAFF')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(usersAfterUnassign.status).toBe(200);
    const listedStaffBAfter = usersAfterUnassign.body.users.find(
      (u: { id: string }) => u.id === staffBId
    );
    expect(listedStaffBAfter.assignedSessions).toEqual([]);

    expect(
      (
        await request(app)
          .get(`/api/sessions/${session1AId}`)
          .set('Authorization', `Bearer ${staffBToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/sessions/${session1AId}/staff`)
          .set('Authorization', `Bearer ${staffBToken}`)
      ).status
    ).toBe(403);
  });

  it('supports server-side search, event/session/status filters, sorting, pagination, total count, and role isolation', async () => {
    const baseTime = new Date('2026-08-10T10:00:00Z').getTime();

    // Seed 6 registrations across 2 events, 3 sessions, and all 5 statuses
    const seedRegs = [
      {
        sessionId: session1AId,
        attendeeName: 'Zara Adams',
        attendeeEmail: 'zara.adams@example.com',
        status: 'RESERVED' as const,
        reservedAt: new Date(baseTime + 1000),
      },
      {
        sessionId: session1AId,
        attendeeName: 'Liam Baker',
        attendeeEmail: 'liam.searchtag@example.com',
        status: 'CONFIRMED' as const,
        reservedAt: new Date(baseTime + 2000),
      },
      {
        sessionId: session1BId, // unassigned to staffA
        attendeeName: 'Noah Clark',
        attendeeEmail: 'noah.clark@example.com',
        status: 'CHECKED_IN' as const,
        reservedAt: new Date(baseTime + 3000),
      },
      {
        sessionId: session1BId, // unassigned to staffA
        attendeeName: 'Emma Searchtag',
        attendeeEmail: 'emma.davis@example.com',
        status: 'CANCELLED' as const,
        reservedAt: new Date(baseTime + 4000),
      },
      {
        sessionId: session2AId, // assigned to staffA
        attendeeName: 'Olivia Evans',
        attendeeEmail: 'olivia.evans@example.com',
        status: 'EXPIRED' as const,
        reservedAt: new Date(baseTime + 5000),
      },
      {
        sessionId: session2AId, // assigned to staffA
        attendeeName: 'Mason Foster',
        attendeeEmail: 'mason.foster@example.com',
        status: 'CHECKED_IN' as const,
        reservedAt: new Date(baseTime + 6000),
      },
    ];

    for (const r of seedRegs) {
      await prisma.registration.create({
        data: {
          sessionId: r.sessionId,
          attendeeName: r.attendeeName,
          attendeeEmail: r.attendeeEmail,
          status: r.status,
          reservedAt: r.reservedAt,
          expiresAt: new Date(r.reservedAt.getTime() + 30 * 60_000),
          createdById: orgId,
        },
      });
    }

    // 1. Organizer total count & pagination (pageSize=2)
    const p1 = await request(app)
      .get('/api/registrations?page=1&pageSize=2&sortBy=reservedAt&sortOrder=asc')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(p1.status).toBe(200);
    expect(p1.body.pagination).toEqual({
      page: 1,
      pageSize: 2,
      totalItems: 6,
      totalPages: 3,
    });
    expect(p1.body.items.map((i: { attendeeName: string }) => i.attendeeName)).toEqual([
      'Zara Adams',
      'Liam Baker',
    ]);

    const p2 = await request(app)
      .get('/api/registrations?page=2&pageSize=2&sortBy=reservedAt&sortOrder=asc')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(p2.body.items.map((i: { attendeeName: string }) => i.attendeeName)).toEqual([
      'Noah Clark',
      'Emma Searchtag',
    ]);

    // 2. Search across attendee name AND email (case-insensitive)
    const searchRes = await request(app)
      .get('/api/registrations?search=SEARCHTAG&sortBy=reservedAt&sortOrder=asc')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.pagination.totalItems).toBe(2);
    expect(
      searchRes.body.items.map((i: { attendeeName: string }) => i.attendeeName)
    ).toEqual(['Liam Baker', 'Emma Searchtag']);

    // StaffA searching same term only sees Liam Baker (assigned session1A), not Emma (unassigned session1B)
    const staffSearchRes = await request(app)
      .get('/api/registrations?search=SEARCHTAG')
      .set('Authorization', `Bearer ${staffAToken}`);
    expect(staffSearchRes.status).toBe(200);
    expect(staffSearchRes.body.pagination.totalItems).toBe(1);
    expect(staffSearchRes.body.items[0].attendeeName).toBe('Liam Baker');

    // Dedicated attendee email filter matches email only (Liam Baker, not Emma Searchtag)
    const emailFilterRes = await request(app)
      .get('/api/registrations?email=SEARCHTAG')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(emailFilterRes.status).toBe(200);
    expect(emailFilterRes.body.pagination.totalItems).toBe(1);
    expect(emailFilterRes.body.items[0].attendeeName).toBe('Liam Baker');

    // StaffA email filter respects session assignment isolation
    const staffEmailUnassigned = await request(app)
      .get('/api/registrations?email=emma')
      .set('Authorization', `Bearer ${staffAToken}`);
    expect(staffEmailUnassigned.status).toBe(200);
    expect(staffEmailUnassigned.body.pagination.totalItems).toBe(0);

    // 3. Filter by Event, Session, and Status
    const byEvent = await request(app)
      .get(`/api/registrations?eventId=${event1Id}`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(byEvent.body.pagination.totalItems).toBe(4);

    // StaffA filtering by event1Id sees only 2 (session1AId), not session1BId
    const staffByEvent = await request(app)
      .get(`/api/registrations?eventId=${event1Id}`)
      .set('Authorization', `Bearer ${staffAToken}`);
    expect(staffByEvent.body.pagination.totalItems).toBe(2);

    // StaffB (unassigned everywhere now) sees 0 registrations even with no filters
    const staffBRegs = await request(app)
      .get('/api/registrations')
      .set('Authorization', `Bearer ${staffBToken}`);
    expect(staffBRegs.status).toBe(200);
    expect(staffBRegs.body.pagination.totalItems).toBe(0);
    expect(staffBRegs.body.items).toHaveLength(0);

    // Filter by Session + Status
    const bySessionAndStatus = await request(app)
      .get(`/api/registrations?sessionId=${session2AId}&status=EXPIRED`)
      .set('Authorization', `Bearer ${staffAToken}`);
    expect(bySessionAndStatus.body.pagination.totalItems).toBe(1);
    expect(bySessionAndStatus.body.items[0].attendeeName).toBe('Olivia Evans');

    // Multi-status filter
    const multiStatus = await request(app)
      .get('/api/registrations?status=RESERVED,CONFIRMED')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(multiStatus.body.pagination.totalItems).toBe(2);

    // 4. Sort by session title ascending (Alpha Track -> Beta Track -> Gamma Track)
    const sortBySession = await request(app)
      .get('/api/registrations?sortBy=session&sortOrder=asc&pageSize=10')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(
      sortBySession.body.items.map(
        (i: { session: { title: string } }) => i.session.title
      )
    ).toEqual([
      'Alpha Track',
      'Alpha Track',
      'Beta Track',
      'Beta Track',
      'Gamma Track',
      'Gamma Track',
    ]);

    // 5. Sort by status ascending
    const sortByStatus = await request(app)
      .get('/api/registrations?sortBy=status&sortOrder=asc&pageSize=10')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(sortByStatus.status).toBe(200);
    expect(sortByStatus.body.items[0].status).toBe('RESERVED');

    // 6. Invalid query params return 400
    expect(
      (
        await request(app)
          .get('/api/registrations?status=INVALID_STATUS')
          .set('Authorization', `Bearer ${orgToken}`)
      ).status
    ).toBe(400);
    expect(
      (
        await request(app)
          .get('/api/registrations?sortBy=attendeeName')
          .set('Authorization', `Bearer ${orgToken}`)
      ).status
    ).toBe(400);
  });
});
