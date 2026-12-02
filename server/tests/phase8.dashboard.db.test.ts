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

const ORG_EMAIL = 'organizer.phase8@conference.local';
const ORG_PASS = 'OrganizerPhase8Pass!';
const STAFF_EMAIL = 'staff.phase8@conference.local';
const STAFF_PASS = 'StaffPhase8Pass!';

describe('Phase 8 DB Integration — Role-Scoped Dashboard KPIs & 14-Day Breakdown', () => {
  let orgToken = '';
  let orgId = '';
  let staffToken = '';
  let staffId = '';

  beforeAll(async () => {
    const setup = await prepareIsolatedTestSchema('phase8_dashboard_test');
    prisma = setup.prisma;
    expect(setup.databaseName).toBe('conference_db_test');

    const env: AppEnv = {
      NODE_ENV: 'test',
      PORT: 4000,
      DATABASE_URL: setup.databaseUrl,
      JWT_SECRET: 'phase8-integration-jwt-secret-min-32-chars',
      JWT_EXPIRES_IN: '1h',
      CORS_ORIGIN: 'http://localhost:5173',
      RESERVATION_HOLD_MINUTES: 30,
      EXPIRY_CRON_SCHEDULE: '* * * * *',
      APP_TIMEZONE: 'UTC',
      SEED_ORGANIZER_NAME: 'Phase 8 Organizer',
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

    staffId = (
      await request(app)
        .post('/api/users')
        .set('Authorization', `Bearer ${orgToken}`)
        .send({ name: 'Phase 8 Staff', email: STAFF_EMAIL, password: STAFF_PASS })
    ).body.user.id;

    staffToken = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: STAFF_EMAIL, password: STAFF_PASS })
    ).body.token;

    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const yesterday = new Date(now.getTime() - 86_400_000);
    const yesterdayStr = yesterday.toISOString().slice(0, 10);
    const fifteenDaysAgo = new Date(now.getTime() - 15 * 86_400_000);

    const ev = await prisma.event.create({
      data: {
        name: 'Dashboard Event',
        description: 'Metrics',
        timezone: 'UTC',
        startDate: new Date(`${yesterdayStr}T00:00:00.000Z`),
        endDate: new Date(`${todayStr}T00:00:00.000Z`),
        venue: 'Main Hall',
      },
    });

    // Session 1 (today, capacity 2 -> full, assigned to staff)
    const s1 = await prisma.session.create({
      data: {
        eventId: ev.id,
        title: 'Today Full Session',
        startTime: new Date(`${todayStr}T10:00:00.000Z`),
        durationMinutes: 60,
        location: 'Room 1',
        capacity: 2,
      },
    });

    // Session 2 (yesterday, capacity 5 -> not full, NOT assigned to staff)
    const s2 = await prisma.session.create({
      data: {
        eventId: ev.id,
        title: 'Yesterday Open Session',
        startTime: new Date(`${yesterdayStr}T10:00:00.000Z`),
        durationMinutes: 60,
        location: 'Room 2',
        capacity: 5,
      },
    });

    await prisma.sessionStaffAssignment.create({
      data: {
        sessionId: s1.id,
        userId: staffId,
        assignedById: orgId,
      },
    });

    // Registrations on s1: 1 CHECKED_IN today, 1 RESERVED, 1 EXPIRED today
    await prisma.registration.create({
      data: {
        sessionId: s1.id,
        attendeeName: 'Checked Today',
        attendeeEmail: 'checked.today@example.com',
        status: 'CHECKED_IN',
        reservedAt: now,
        expiresAt: new Date(now.getTime() + 30 * 60_000),
        confirmedAt: now,
        checkedInAt: now,
        createdById: orgId,
      },
    });
    await prisma.registration.create({
      data: {
        sessionId: s1.id,
        attendeeName: 'Reserved Today',
        attendeeEmail: 'reserved.today@example.com',
        status: 'RESERVED',
        reservedAt: now,
        expiresAt: new Date(now.getTime() + 30 * 60_000),
        createdById: orgId,
      },
    });
    await prisma.registration.create({
      data: {
        sessionId: s1.id,
        attendeeName: 'Expired This Week',
        attendeeEmail: 'expired.week@example.com',
        status: 'EXPIRED',
        reservedAt: now,
        expiresAt: now,
        expiredAt: now,
        createdById: orgId,
      },
    });

    // Registrations on s2 (unassigned to staff): 1 CHECKED_IN yesterday, 1 EXPIRED 15 days ago
    await prisma.registration.create({
      data: {
        sessionId: s2.id,
        attendeeName: 'Checked Yesterday',
        attendeeEmail: 'checked.yesterday@example.com',
        status: 'CHECKED_IN',
        reservedAt: yesterday,
        expiresAt: new Date(yesterday.getTime() + 30 * 60_000),
        confirmedAt: yesterday,
        checkedInAt: yesterday,
        createdById: orgId,
      },
    });
    await prisma.registration.create({
      data: {
        sessionId: s2.id,
        attendeeName: 'Expired Old',
        attendeeEmail: 'expired.old@example.com',
        status: 'EXPIRED',
        reservedAt: fifteenDaysAgo,
        expiresAt: fifteenDaysAgo,
        expiredAt: fifteenDaysAgo,
        createdById: orgId,
      },
    });
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('computes accurate Organizer and Staff-scoped KPIs, breakdowns, and zero-filled 14-day check-in series', async () => {
    const orgDash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(orgDash.status).toBe(200);
    expect(orgDash.body.timezone).toBe('UTC');
    expect(orgDash.body.kpis).toEqual({
      sessionsToday: 1,
      checkedInToday: 1,
      expiredThisWeek: 1,
      sessionsAtCapacity: 1,
    });
    expect(orgDash.body.byStatus).toEqual({
      RESERVED: 1,
      CONFIRMED: 0,
      CHECKED_IN: 2,
      CANCELLED: 0,
      EXPIRED: 2,
    });
    expect(orgDash.body.bySession).toHaveLength(2);
    expect(orgDash.body.checkInsLast14Days).toHaveLength(14);
    const total14DayCheckIns = orgDash.body.checkInsLast14Days.reduce(
      (sum: number, d: { count: number }) => sum + d.count,
      0
    );
    expect(total14DayCheckIns).toBe(2);

    // Staff sees only s1 (1 session, 1 checkedIn total)
    const staffDash = await request(app)
      .get('/api/dashboard')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffDash.status).toBe(200);
    expect(staffDash.body.bySession).toHaveLength(1);
    expect(staffDash.body.bySession[0].title).toBe('Today Full Session');
    expect(staffDash.body.byStatus.CHECKED_IN).toBe(1);
    expect(staffDash.body.byStatus.EXPIRED).toBe(1);
  });
});
