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

const ORG_EMAIL = 'organizer.phase7@conference.local';
const ORG_PASS = 'OrganizerPhase7Pass!';
const STAFF_EMAIL = 'staff.phase7@conference.local';
const STAFF_PASS = 'StaffPhase7Pass!';

describe('Phase 7 DB Integration — At-Capacity Alerts, Dismissal, Reappearance & RBAC', () => {
  let orgToken = '';
  let staffToken = '';
  let staffId = '';
  let eventId = '';
  let assignedSessionId = '';
  let unassignedSessionId = '';

  beforeAll(async () => {
    const setup = await prepareIsolatedTestSchema('phase7_alerts_test');
    prisma = setup.prisma;
    expect(setup.databaseName).toBe('conference_db_test');

    const env: AppEnv = {
      NODE_ENV: 'test',
      PORT: 4000,
      DATABASE_URL: setup.databaseUrl,
      JWT_SECRET: 'phase7-integration-jwt-secret-min-32-chars',
      JWT_EXPIRES_IN: '1h',
      CORS_ORIGIN: 'http://localhost:5173',
      RESERVATION_HOLD_MINUTES: 30,
      EXPIRY_CRON_SCHEDULE: '* * * * *',
      APP_TIMEZONE: 'UTC',
      SEED_ORGANIZER_NAME: 'Phase 7 Organizer',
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
        .send({ email: ORG_EMAIL, password: ORG_PASS })
    ).body.token;

    staffId = (
      await request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${orgToken}`)
        .send({ name: 'Phase 7 Staff', email: STAFF_EMAIL, password: STAFF_PASS })
    ).body.user.id;

    staffToken = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: STAFF_EMAIL, password: STAFF_PASS })
    ).body.token;

    eventId = (
      await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          name: 'Alerts Event',
          description: 'Alert lifecycle',
          timezone: 'UTC',
          startDate: '2026-11-01',
          endDate: '2026-11-02',
          venue: 'Main Hall',
        })
    ).body.event.id;

    assignedSessionId = (
      await request(app)
        .post(`/api/events/${eventId}/sessions`)
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          title: 'Assigned Full Session',
          startTime: '2026-11-01T10:00:00Z',
          durationMinutes: 60,
          location: 'Room A',
          capacity: 2,
        })
    ).body.session.id;

    unassignedSessionId = (
      await request(app)
        .post(`/api/events/${eventId}/sessions`)
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          title: 'Unassigned Full Session',
          startTime: '2026-11-01T12:00:00Z',
          durationMinutes: 60,
          location: 'Room B',
          capacity: 1,
        })
    ).body.session.id;

    await request(app)
      .post(`/api/sessions/${assignedSessionId}/staff`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ userId: staffId });
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('triggers, scopes, dismisses, and reappears capacity alerts across cancellation and expiry', async () => {
    // Fill both sessions to capacity
    const r1 = await request(app)
      .post(`/api/sessions/${assignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ attendeeName: 'A1', attendeeEmail: 'a1@example.com' });
    const r2 = await request(app)
      .post(`/api/sessions/${assignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ attendeeName: 'A2', attendeeEmail: 'a2@example.com' });
    await request(app)
      .post(`/api/sessions/${unassignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ attendeeName: 'B1', attendeeEmail: 'b1@example.com' });

    // Organizer sees 2 active alerts; Staff sees only 1 (assignedSessionId)
    const orgAlerts1 = await request(app)
      .get('/api/alerts')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(orgAlerts1.status).toBe(200);
    expect(orgAlerts1.body.activeCount).toBe(2);

    const staffAlerts1 = await request(app)
      .get('/api/alerts')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffAlerts1.status).toBe(200);
    expect(staffAlerts1.body.activeCount).toBe(1);
    expect(staffAlerts1.body.alerts[0].sessionId).toBe(assignedSessionId);

    // Staff cannot dismiss alerts (403)
    const staffDismiss = await request(app)
      .post(`/api/alerts/${assignedSessionId}/dismiss`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffDismiss.status).toBe(403);

    // Organizer dismisses assignedSessionId alert
    const orgDismiss = await request(app)
      .post(`/api/alerts/${assignedSessionId}/dismiss`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(orgDismiss.status).toBe(200);
    expect(orgDismiss.body.alert.state).toBe('DISMISSED');

    const orgAlerts2 = await request(app)
      .get('/api/alerts')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(orgAlerts2.body.activeCount).toBe(1);

    const staffAlerts2 = await request(app)
      .get('/api/alerts')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffAlerts2.body.activeCount).toBe(0);

    // Cancellation frees a seat -> state resets to NONE; refilling brings alert BACK!
    await request(app)
      .post(`/api/registrations/${r2.body.registration.id}/cancel`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({});

    const r3 = await request(app)
      .post(`/api/sessions/${assignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ attendeeName: 'A3', attendeeEmail: 'a3@example.com' });
    expect(r3.status).toBe(201);

    const staffAlertsReappeared = await request(app)
      .get('/api/alerts')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffAlertsReappeared.body.activeCount).toBe(1);

    // Dismiss again, then expire r1 via expiry worker -> refill -> alert reappears again!
    await request(app)
      .post(`/api/alerts/${assignedSessionId}/dismiss`)
      .set('Authorization', `Bearer ${orgToken}`);

    await prisma.registration.update({
      where: { id: r1.body.registration.id },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    await expireStaleReservations(prisma, new Date());

    await request(app)
      .post(`/api/sessions/${assignedSessionId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ attendeeName: 'A4', attendeeEmail: 'a4@example.com' });

    const staffAlertsAfterExpiryRefill = await request(app)
      .get('/api/alerts')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffAlertsAfterExpiryRefill.body.activeCount).toBe(1);

    // Archiving the event excludes its active alerts
    await request(app)
      .patch(`/api/events/${eventId}/archive`)
      .set('Authorization', `Bearer ${orgToken}`);

    const orgAlertsArchived = await request(app)
      .get('/api/alerts')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(orgAlertsArchived.body.activeCount).toBe(0);
  });
});
