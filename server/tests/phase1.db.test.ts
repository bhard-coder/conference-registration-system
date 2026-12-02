import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedInitialOrganizer } from '../prisma/seed.js';
import type { AppPrismaClient } from '../src/lib/prisma.js';
import { prepareIsolatedTestSchema } from './helpers/testDb.js';

let prisma: AppPrismaClient;

describe('Phase 1 DB Integration — PostgreSQL Constraints, Trigger & Seed', () => {
  beforeAll(async () => {
    const setup = await prepareIsolatedTestSchema('phase1_db_test');
    prisma = setup.prisma;
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('seeds the initial Organizer idempotently', async () => {
    const first = await seedInitialOrganizer(prisma, {
      email: 'Test.Org@Conference.Local',
      password: 'StrongPassword123!',
    });
    const second = await seedInitialOrganizer(prisma, {
      email: 'test.org@conference.local',
      password: 'StrongPassword123!',
    });

    expect(first.user.email).toBe('test.org@conference.local');
    expect(first.user.role).toBe('ORGANIZER');
    expect(second.created).toBe(false);
    expect(second.user.id).toBe(first.user.id);
  });

  it('enforces case-insensitive unique User emails, active registration uniqueness, ON DELETE RESTRICT, and RegistrationHistory SQL immutability', async () => {
    const organizer = await prisma.user.findUniqueOrThrow({
      where: { email: 'test.org@conference.local' },
    });

    // 1. User_email_lower_idx blocks case-variant duplicate at raw SQL level
    await expect(
      prisma.$executeRaw`
        INSERT INTO "User" ("id", "email", "name", "passwordHash", "role", "isActive", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), 'TEST.ORG@conference.local', 'Dup', 'hash', 'STAFF', true, NOW(), NOW())
      `
    ).rejects.toThrow();

    // 2. Event DATE range constraint
    await expect(
      prisma.event.create({
        data: {
          name: 'Invalid Range Event',
          description: 'Invalid dates',
          timezone: 'UTC',
          startDate: new Date('2026-06-15'),
          endDate: new Date('2026-06-14'),
          venue: 'Main Hall',
        },
      })
    ).rejects.toThrow();

    const event = await prisma.event.create({
      data: {
        name: 'Phase 1 Test Event',
        description: 'Testing DB integrity',
        timezone: 'America/New_York',
        startDate: new Date('2026-06-15'),
        endDate: new Date('2026-06-16'),
        venue: 'Main Hall',
      },
    });

    const session = await prisma.session.create({
      data: {
        eventId: event.id,
        title: 'Keynote',
        startTime: new Date('2026-06-15T14:00:00Z'),
        durationMinutes: 60,
        location: 'Room A',
        capacity: 10,
      },
    });

    const reg = await prisma.registration.create({
      data: {
        sessionId: session.id,
        attendeeName: 'Jane Doe',
        attendeeEmail: 'jane@example.com',
        status: 'RESERVED',
        expiresAt: new Date(Date.now() + 30 * 60_000),
        createdById: organizer.id,
      },
    });

    // 3. Partial unique index rejects duplicate active registration (case-insensitive)
    await expect(
      prisma.registration.create({
        data: {
          sessionId: session.id,
          attendeeName: 'Jane Doe',
          attendeeEmail: 'JANE@example.com',
          status: 'CONFIRMED',
          expiresAt: new Date(Date.now() + 30 * 60_000),
          createdById: organizer.id,
        },
      })
    ).rejects.toThrow();

    // 4. Cancelled registrations allow re-registration
    const cancelledReg = await prisma.registration.create({
      data: {
        sessionId: session.id,
        attendeeName: 'Bob',
        attendeeEmail: 'bob@example.com',
        status: 'CANCELLED',
        cancelledAt: new Date(),
        expiresAt: new Date(Date.now() + 30 * 60_000),
        createdById: organizer.id,
      },
    });
    const reReg = await prisma.registration.create({
      data: {
        sessionId: session.id,
        attendeeName: 'Bob',
        attendeeEmail: 'bob@example.com',
        status: 'RESERVED',
        expiresAt: new Date(Date.now() + 30 * 60_000),
        createdById: organizer.id,
      },
    });
    expect(reReg.id).not.toBe(cancelledReg.id);

    // 5. RegistrationHistory SQL trigger rejects UPDATE and DELETE
    const hist = await prisma.registrationHistory.create({
      data: {
        registrationId: reg.id,
        entryType: 'CREATED',
        toStatus: 'RESERVED',
        actorId: organizer.id,
        actorType: 'USER',
      },
    });

    await expect(
      prisma.$executeRaw`UPDATE "RegistrationHistory" SET "note" = 'edited' WHERE "id" = ${hist.id}::uuid`
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.$executeRaw`DELETE FROM "RegistrationHistory" WHERE "id" = ${hist.id}::uuid`
    ).rejects.toThrow(/immutable/i);

    // 6. ON DELETE RESTRICT blocks deleting referenced Session / Registration / User
    await expect(prisma.session.delete({ where: { id: session.id } })).rejects.toThrow();
    await expect(prisma.registration.delete({ where: { id: reg.id } })).rejects.toThrow();
    await expect(prisma.user.delete({ where: { id: organizer.id } })).rejects.toThrow();
  });
});
