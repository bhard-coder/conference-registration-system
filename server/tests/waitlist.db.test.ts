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

const ORG_EMAIL = 'organizer.waitlist@conference.local';
const ORG_PASS = 'OrganizerWaitlistPass!';
const STAFF_EMAIL = 'staff.waitlist@conference.local';
const STAFF_PASS = 'StaffWaitlistPass!';

describe('Waitlist DB Integration — Queueing, FIFO Auto-Promotion, Manual Promote & Remove', () => {
  let orgToken = '';
  let staffToken = '';
  let staffId = '';
  let eventId = '';
  let sessionId = '';
  let unassignedSessionId = '';

  beforeAll(async () => {
    const setup = await prepareIsolatedTestSchema('waitlist_db_test');
    prisma = setup.prisma;
    expect(setup.databaseName).toBe('conference_db_test');

    const env: AppEnv = {
      NODE_ENV: 'test',
      PORT: 4000,
      DATABASE_URL: setup.databaseUrl,
      JWT_SECRET: 'waitlist-integration-jwt-secret-min-32-chars',
      JWT_EXPIRES_IN: '1h',
      CORS_ORIGIN: 'http://localhost:5173',
      RESERVATION_HOLD_MINUTES: 30,
      EXPIRY_CRON_SCHEDULE: '* * * * *',
      APP_TIMEZONE: 'UTC',
      SEED_ORGANIZER_NAME: 'Waitlist Organizer',
      SEED_ORGANIZER_EMAIL: ORG_EMAIL,
      SEED_ORGANIZER_PASSWORD: ORG_PASS,
    };

    await seedInitialOrganizer(prisma, {
      name: env.SEED_ORGANIZER_NAME,
      email: ORG_EMAIL,
      password: ORG_PASS,
    });

    app = createApp({ prisma, env });

    orgToken = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: ORG_EMAIL, password: ORG_PASS, role: 'ORGANIZER' })
    ).body.token;

    const staffRes = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ name: 'Waitlist Staff', email: STAFF_EMAIL, password: STAFF_PASS });
    staffId = staffRes.body.user.id;

    staffToken = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: STAFF_EMAIL, password: STAFF_PASS, role: 'STAFF' })
    ).body.token;

    const evRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Waitlist Summit',
        description: 'Testing waiting lists',
        timezone: 'UTC',
        startDate: '2026-10-10',
        endDate: '2026-10-11',
        venue: 'Hall W',
      });
    eventId = evRes.body.event.id;

    const sessRes = await request(app)
      .post(`/api/events/${eventId}/sessions`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Keynote Waitlist',
        startTime: '2026-10-10T10:00:00Z',
        durationMinutes: 60,
        location: 'Room W1',
        capacity: 1,
      });
    sessionId = sessRes.body.session.id;

    const unRes = await request(app)
      .post(`/api/events/${eventId}/sessions`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        title: 'Unassigned Full Session',
        startTime: '2026-10-10T12:00:00Z',
        durationMinutes: 60,
        location: 'Room W2',
        capacity: 1,
      });
    unassignedSessionId = unRes.body.session.id;

    await request(app)
      .post(`/api/sessions/${sessionId}/staff`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ userId: staffId });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('rejects waitlist while open seats exist, queues FIFO when full, and auto-promotes on cancel, expiry, and capacity increase', async () => {
    // Waitlist rejected while seat is still available
    const openWaitlist = await request(app)
      .post(`/api/sessions/${sessionId}/waitlist`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ attendeeName: 'Too Early', attendeeEmail: 'early@example.com' });
    expect(openWaitlist.status).toBe(409);

    // Fill the single seat with Seat Holder 1
    const firstReg = await request(app)
      .post(`/api/sessions/${sessionId}/registrations`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        attendeeName: 'Seat Holder 1',
        attendeeEmail: 'holder1@example.com',
        ticketTier: 'SESSION_ONLY',
      });
    expect(firstReg.status).toBe(201);
    const holder1Id = firstReg.body.registration.id as string;

    // Direct registration still returns 409 when full
    const overbook = await request(app)
      .post(`/api/sessions/${sessionId}/registrations`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ attendeeName: 'Overflow', attendeeEmail: 'wait1@example.com' });
    expect(overbook.status).toBe(409);

    // Duplicate active attendee cannot join waitlist (409)
    const dupRegWaitlist = await request(app)
      .post(`/api/sessions/${sessionId}/waitlist`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ attendeeName: 'Seat Holder 1', attendeeEmail: 'HOLDER1@example.com' });
    expect(dupRegWaitlist.status).toBe(409);

    // Add Waitlist #1 (Rs. 200) and Waitlist #2 (Rs. 300)
    const w1Res = await request(app)
      .post(`/api/sessions/${sessionId}/waitlist`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        attendeeName: 'Wait One',
        attendeeEmail: 'wait1@example.com',
        ticketTier: 'SESSION_WITH_QA',
      });
    expect(w1Res.status).toBe(201);
    expect(w1Res.body.entry.status).toBe('WAITING');
    expect(w1Res.body.entry.ticketPriceInr).toBe(200);
    const w1Id = w1Res.body.entry.id as string;

    // Duplicate waitlist email returns 409
    const dupWait = await request(app)
      .post(`/api/sessions/${sessionId}/waitlist`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ attendeeName: 'Wait One Dup', attendeeEmail: 'WAIT1@example.com' });
    expect(dupWait.status).toBe(409);

    const w2Res = await request(app)
      .post(`/api/sessions/${sessionId}/waitlist`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        attendeeName: 'Wait Two',
        attendeeEmail: 'wait2@example.com',
        ticketTier: 'SESSION_QA_AND_FOOD',
      });
    expect(w2Res.status).toBe(201);
    const w2Id = w2Res.body.entry.id as string;

    // Staff cannot access unassigned session waitlist (403)
    const unassignedList = await request(app)
      .get(`/api/sessions/${unassignedSessionId}/waitlist`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(unassignedList.status).toBe(403);

    // Manual promotion while full returns 409
    const promoteFull = await request(app)
      .post(`/api/waitlist/${w1Id}/promote`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(promoteFull.status).toBe(409);

    // Cancel Holder 1 -> Waitlist #1 is automatically promoted FIFO into RESERVED!
    const cancel1 = await request(app)
      .post(`/api/registrations/${holder1Id}/cancel`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({});
    expect(cancel1.status).toBe(200);

    const listAfterCancel = await request(app)
      .get(`/api/sessions/${sessionId}/waitlist`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(listAfterCancel.status).toBe(200);
    expect(listAfterCancel.body.entries.map((e: { id: string }) => e.id)).toEqual([w2Id]);

    const regsAfterCancel = await request(app)
      .get(`/api/registrations?sessionId=${sessionId}&status=RESERVED`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(regsAfterCancel.body.items).toHaveLength(1);
    const promotedWait1Reg = regsAfterCancel.body.items[0];
    expect(promotedWait1Reg.attendeeEmail).toBe('wait1@example.com');
    expect(promotedWait1Reg.ticketTier).toBe('SESSION_WITH_QA');
    expect(promotedWait1Reg.ticketPriceInr).toBe(200);

    // Backdate Wait1's reservation expiry and sweep -> Wait2 is auto-promoted by SYSTEM!
    await prisma.registration.update({
      where: { id: promotedWait1Reg.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });

    const sweep = await expireStaleReservations(prisma, new Date(), 30);
    expect(sweep.expiredCount).toBe(1);

    const regsAfterExpiry = await request(app)
      .get(`/api/registrations?sessionId=${sessionId}&status=RESERVED`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(regsAfterExpiry.body.items).toHaveLength(1);
    expect(regsAfterExpiry.body.items[0].attendeeEmail).toBe('wait2@example.com');
    expect(regsAfterExpiry.body.items[0].ticketPriceInr).toBe(300);

    // Add Wait3 & Wait4; remove Wait4; increase capacity to 2 -> Wait3 auto-promotes
    const w3Res = await request(app)
      .post(`/api/sessions/${sessionId}/waitlist`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ attendeeName: 'Wait Three', attendeeEmail: 'wait3@example.com' });
    expect(w3Res.status).toBe(201);

    const w4Res = await request(app)
      .post(`/api/sessions/${sessionId}/waitlist`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ attendeeName: 'Wait Four', attendeeEmail: 'wait4@example.com' });
    expect(w4Res.status).toBe(201);

    const del4 = await request(app)
      .delete(`/api/waitlist/${w4Res.body.entry.id}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(del4.status).toBe(200);
    expect(del4.body.entry.status).toBe('REMOVED');

    const capUpRes = await request(app)
      .patch(`/api/sessions/${sessionId}`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ capacity: 2 });
    expect(capUpRes.status).toBe(200);
    expect(capUpRes.body.session.occupiedSeats).toBe(2);
    expect(capUpRes.body.session.waitlistCount).toBe(0);

    // Also test manual promotion when a seat is opened manually on a full-then-cancelled session with capacity > occupied
    // Reduce isn't possible (2 occupied), so raise capacity to 3 while empty waitlist, waitlist can't add, etc.
    // Instead: cancel wait2, wait3 stays; raise cap? Let's test manual promote cleanly by adding when full (cap=2, occ=2),
    // wait5 added, increase cap? No, auto-promote fills on capUp. Manual promote applies if an entry exists when a seat is free
    // (e.g. from external update or race) -> verify POST /api/waitlist/:id/promote directly on an entry when seat is free:
    const w5Manual = await prisma.sessionWaitlistEntry.create({
      data: {
        sessionId,
        attendeeName: 'Manual Promote Guest',
        attendeeEmail: 'manual@example.com',
        ticketTier: 'SESSION_ONLY',
        ticketPriceInr: 100,
        status: 'WAITING',
      },
    });
    await prisma.session.update({ where: { id: sessionId }, data: { capacity: 3 } });

    const manualPromote = await request(app)
      .post(`/api/waitlist/${w5Manual.id}/promote`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(manualPromote.status).toBe(200);
    expect(manualPromote.body.entry.status).toBe('PROMOTED');
    expect(manualPromote.body.registration.attendeeEmail).toBe('manual@example.com');
  });
});
