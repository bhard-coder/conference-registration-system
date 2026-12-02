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

const ORG_EMAIL = 'organizer.phase6@conference.local';
const ORG_PASS = 'OrganizerPhase6Pass!';
const STAFF_EMAIL = 'staff.phase6@conference.local';
const STAFF_PASS = 'StaffPhase6Pass!';

describe('Phase 6 DB Integration — Partial-Success CSV Import & Check-In Export', () => {
  let orgToken = '';
  let staffToken = '';
  let staffId = '';
  let sessionAssignedId = '';
  let sessionUnassignedId = '';

  beforeAll(async () => {
    const setup = await prepareIsolatedTestSchema('phase6_csv_test');
    prisma = setup.prisma;
    expect(setup.databaseName).toBe('conference_db_test');

    const env: AppEnv = {
      NODE_ENV: 'test',
      PORT: 4000,
      DATABASE_URL: setup.databaseUrl,
      JWT_SECRET: 'phase6-integration-jwt-secret-min-32-chars',
      JWT_EXPIRES_IN: '1h',
      CORS_ORIGIN: 'http://localhost:5173',
      RESERVATION_HOLD_MINUTES: 30,
      EXPIRY_CRON_SCHEDULE: '* * * * *',
      APP_TIMEZONE: 'UTC',
      SEED_ORGANIZER_NAME: 'Phase 6 Organizer',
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
        .send({ name: 'Phase 6 Staff', email: STAFF_EMAIL, password: STAFF_PASS })
    ).body.user.id;

    staffToken = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: STAFF_EMAIL, password: STAFF_PASS })
    ).body.token;

    const ev = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'CSV Summit',
        description: 'CSV tests',
        timezone: 'UTC',
        startDate: '2026-09-10',
        endDate: '2026-09-11',
        venue: 'Hall C',
      });

    sessionAssignedId = (
      await request(app)
        .post(`/api/events/${ev.body.event.id}/sessions`)
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          title: 'CSV Track',
          startTime: '2026-09-10T10:00:00Z',
          durationMinutes: 60,
          location: 'Room 1',
          capacity: 4,
        })
    ).body.session.id;

    sessionUnassignedId = (
      await request(app)
        .post(`/api/events/${ev.body.event.id}/sessions`)
        .set('Authorization', `Bearer ${orgToken}`)
        .send({
          title: 'Unassigned CSV Track',
          startTime: '2026-09-10T12:00:00Z',
          durationMinutes: 60,
          location: 'Room 2',
          capacity: 4,
        })
    ).body.session.id;

    await request(app)
      .post(`/api/sessions/${sessionAssignedId}/staff`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ userId: staffId });
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('performs partial-success CSV import with per-row report and enforces Staff RBAC', async () => {
    // Seed 1 active attendee and 1 cancelled attendee before CSV import
    await request(app)
      .post(`/api/sessions/${sessionAssignedId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ attendeeName: 'Existing Active', attendeeEmail: 'existing@example.com' });

    const cancelledCreate = await request(app)
      .post(`/api/sessions/${sessionAssignedId}/registrations`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ attendeeName: 'Cancelled Prior', attendeeEmail: 'cancelled@example.com' });
    await request(app)
      .post(`/api/registrations/${cancelledCreate.body.registration.id}/cancel`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({});

    // Staff cannot bulk-import (403)
    const staffImport = await request(app)
      .post(`/api/sessions/${sessionAssignedId}/registrations/import`)
      .set('Authorization', `Bearer ${staffToken}`)
      .attach('file', Buffer.from('name,email\nBob,bob@example.com\n'), 'attendees.csv');
    expect(staffImport.status).toBe(403);

    // Missing required headers -> 400
    const badHeader = await request(app)
      .post(`/api/sessions/${sessionAssignedId}/registrations/import`)
      .set('Authorization', `Bearer ${orgToken}`)
      .attach('file', Buffer.from('full_name,mail\nBob,bob@example.com\n'), 'bad.csv');
    expect(badHeader.status).toBe(400);

    // Mixed CSV:
    // Row 2: valid (creates seat 2/4)
    // Row 3: invalid email -> rejected
    // Row 4: missing name -> rejected
    // Row 5: DB active duplicate -> duplicate
    // Row 6: prior CANCELLED email -> created (seat 3/4)
    // Row 7: valid with formula prefix -> created (seat 4/4, fills capacity!)
    // Row 8: in-file duplicate of Row 2 -> duplicate
    // Row 9: valid email but session now full -> rejected
    const csvContent = [
      'Name,Email',
      'Alice New,alice@example.com',
      'Bad Email,not-an-email',
      ',missing-name@example.com',
      'Dup Active,EXISTING@example.com',
      'Cancelled Rebook,cancelled@example.com',
      '=Formula Name,formula@example.com',
      'Alice InFile Dup,ALICE@example.com',
      'Overflow User,overflow@example.com',
    ].join('\n');

    const importRes = await request(app)
      .post(`/api/sessions/${sessionAssignedId}/registrations/import`)
      .set('Authorization', `Bearer ${orgToken}`)
      .attach('file', Buffer.from(csvContent, 'utf8'), 'import.csv');

    expect(importRes.status).toBe(200);
    expect(importRes.body.summary).toEqual({
      totalRows: 8,
      createdCount: 3,
      duplicateCount: 2,
      rejectedCount: 3,
    });

    expect(importRes.body.rows.map((r: { outcome: string }) => r.outcome)).toEqual([
      'created',
      'rejected',
      'rejected',
      'duplicate',
      'created',
      'created',
      'duplicate',
      'rejected',
    ]);
    expect(importRes.body.rows[7].reason).toMatch(/full capacity/i);

    // Verify capacity alert triggered when 4/4 reached
    const sessDetail = await request(app)
      .get(`/api/sessions/${sessionAssignedId}`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(sessDetail.body.session.occupiedSeats).toBe(4);
    expect(sessDetail.body.session.capacityAlert.state).toBe('ACTIVE');
  });

  it('exports check-in sheet CSV for Organizer and assigned Staff with formula neutralization, blocking unassigned Staff', async () => {
    const orgExport = await request(app)
      .get(`/api/sessions/${sessionAssignedId}/registrations/export`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(orgExport.status).toBe(200);
    expect(orgExport.headers['content-type']).toMatch(/text\/csv/i);
    expect(orgExport.text).toContain('Attendee Name,Email,Status,Reserved At');
    expect(orgExport.text).toContain("'=Formula Name,formula@example.com,RESERVED");

    const staffAssignedExport = await request(app)
      .get(`/api/sessions/${sessionAssignedId}/registrations/export`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffAssignedExport.status).toBe(200);
    expect(staffAssignedExport.text).toContain('alice@example.com');

    const staffUnassignedExport = await request(app)
      .get(`/api/sessions/${sessionUnassignedId}/registrations/export`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffUnassignedExport.status).toBe(403);
  });

  it('imports per-row CSV ticket preferences defaulting blanks to Rs. 100 and allows Organizer-only ticket updates', async () => {
    const csvWithTickets = [
      'name,email,Ticket Tier',
      'Blank Default,blank.ticket@example.com,',
      'QA Attendee,qa.ticket@example.com,Re.200',
      'Food Attendee,food.ticket@example.com,300 session',
      'Invalid Ticket,bad.ticket@example.com,999',
    ].join('\n');

    const importRes = await request(app)
      .post(`/api/sessions/${sessionUnassignedId}/registrations/import`)
      .set('Authorization', `Bearer ${orgToken}`)
      .attach('file', Buffer.from(csvWithTickets, 'utf8'), 'tickets.csv');

    expect(importRes.status).toBe(200);
    expect(importRes.body.summary).toEqual({
      totalRows: 4,
      createdCount: 3,
      duplicateCount: 0,
      rejectedCount: 1,
    });
    expect(importRes.body.rows[0].ticketPriceInr).toBe(100);
    expect(importRes.body.rows[1].ticketPriceInr).toBe(200);
    expect(importRes.body.rows[2].ticketPriceInr).toBe(300);

    const listRes = await request(app)
      .get(`/api/registrations?sessionId=${sessionUnassignedId}&sortBy=reservedAt&sortOrder=asc`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(listRes.status).toBe(200);
    const [blankReg, qaReg, foodReg] = listRes.body.items;
    expect(blankReg.ticketTier).toBe('SESSION_ONLY');
    expect(blankReg.ticketPriceInr).toBe(100);
    expect(qaReg.ticketTier).toBe('SESSION_WITH_QA');
    expect(qaReg.ticketPriceInr).toBe(200);
    expect(foodReg.ticketTier).toBe('SESSION_QA_AND_FOOD');
    expect(foodReg.ticketPriceInr).toBe(300);

    // Staff cannot change ticket tiers (403)
    const staffTicketAttempt = await request(app)
      .patch(`/api/registrations/${blankReg.id}/ticket`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ ticketTier: 'SESSION_QA_AND_FOOD' });
    expect(staffTicketAttempt.status).toBe(403);

    // Organizer changes attendee ticket on request -> updates price + appends history note
    const orgTicketUpdate = await request(app)
      .patch(`/api/registrations/${blankReg.id}/ticket`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ ticketTier: 'SESSION_QA_AND_FOOD' });
    expect(orgTicketUpdate.status).toBe(200);
    expect(orgTicketUpdate.body.registration.ticketTier).toBe('SESSION_QA_AND_FOOD');
    expect(orgTicketUpdate.body.registration.ticketPriceInr).toBe(300);

    const historyRes = await request(app)
      .get(`/api/registrations/${blankReg.id}/history`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(historyRes.status).toBe(200);
    expect(
      historyRes.body.history.some((h: { note: string | null }) =>
        h.note?.includes('Ticket changed from Rs. 100 (SESSION_ONLY) to Rs. 300 (SESSION_QA_AND_FOOD)')
      )
    ).toBe(true);

    // Cancelled registration cannot have its ticket changed (409)
    await request(app)
      .post(`/api/registrations/${blankReg.id}/cancel`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({});
    const cancelledTicketAttempt = await request(app)
      .patch(`/api/registrations/${blankReg.id}/ticket`)
      .set('Authorization', `Bearer ${orgToken}`)
      .send({ ticketTier: 'SESSION_ONLY' });
    expect(cancelledTicketAttempt.status).toBe(409);
  });
});
