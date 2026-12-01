import bcrypt from 'bcryptjs';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { loadEnv, type AppEnv } from '../src/config/env.js';
import { createPrismaClient, type AppPrismaClient } from '../src/lib/prisma.js';
import { createAuthenticateMiddleware } from '../src/middleware/authenticate.js';
import { requireRole } from '../src/middleware/authorize.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { normalizeEmail } from '../src/utils/email.js';

const TEST_ENV: AppEnv = {
  NODE_ENV: 'test',
  PORT: 4000,
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/conference_registration_test',
  JWT_SECRET: 'test-jwt-secret-with-plenty-of-length-1234',
  JWT_EXPIRES_IN: '1h',
  CORS_ORIGIN: 'http://localhost:5173',
  RESERVATION_HOLD_MINUTES: 30,
  EXPIRY_CRON_SCHEDULE: '* * * * *',
  APP_TIMEZONE: 'UTC',
  SEED_ORGANIZER_NAME: 'Test Organizer',
  SEED_ORGANIZER_EMAIL: 'organizer@conference.local',
  SEED_ORGANIZER_PASSWORD: 'ChangeMe123!',
};

function createMockPrisma(users: Array<{
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: 'ORGANIZER' | 'STAFF';
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}>): AppPrismaClient {
  const projectUser = (
    u: (typeof users)[number],
    select?: Record<string, boolean>
  ) => {
    if (!select) return { ...u };
    const out: Record<string, unknown> = {};
    for (const [key, enabled] of Object.entries(select)) {
      if (enabled && key in u) {
        out[key] = u[key as keyof typeof u];
      }
    }
    return out;
  };

  return {
    user: {
      async findUnique({
        where,
        select,
      }: {
        where: { id?: string; email?: string };
        select?: Record<string, boolean>;
      }) {
        const found = users.find((u) =>
          where.id ? u.id === where.id : u.email === where.email
        );
        return found ? projectUser(found, select) : null;
      },
    },
  } as unknown as AppPrismaClient;
}

describe('Phase 1 — Foundation, Config, Immutability Guard & Auth Middleware', () => {
  it('normalizes emails by trimming and converting to lowercase', () => {
    expect(normalizeEmail('  Alice.Smith@Example.COM \t')).toBe('alice.smith@example.com');
  });

  it('validates environment variables including APP_TIMEZONE and production secrets', () => {
    const devEnv = loadEnv({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/db',
      JWT_SECRET: 'dev-secret-at-least-16-chars',
    });
    expect(devEnv.RESERVATION_HOLD_MINUTES).toBe(30);
    expect(devEnv.APP_TIMEZONE).toBe('UTC');

    expect(() =>
      loadEnv({
        NODE_ENV: 'development',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/db',
        JWT_SECRET: 'dev-secret-at-least-16-chars',
        APP_TIMEZONE: 'Invalid/Zone',
      })
    ).toThrow(/APP_TIMEZONE/);

    expect(() =>
      loadEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/db',
        JWT_SECRET: 'short-secret-under-32-chars',
      })
    ).toThrow(/Invalid environment configuration/);
  });

  it('blocks update, updateMany, upsert, delete, and deleteMany on RegistrationHistory via Prisma $extends', async () => {
    const prisma = createPrismaClient();

    await expect(
      prisma.registrationHistory.update({
        where: { id: '00000000-0000-0000-0000-000000000001' },
        data: { note: 'tampered' },
      })
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.registrationHistory.updateMany({
        data: { note: 'tampered' },
      })
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.registrationHistory.upsert({
        where: { id: '00000000-0000-0000-0000-000000000001' },
        create: {
          registrationId: '00000000-0000-0000-0000-000000000002',
          entryType: 'NOTE',
          actorType: 'USER',
        },
        update: { note: 'tampered' },
      })
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.registrationHistory.delete({
        where: { id: '00000000-0000-0000-0000-000000000001' },
      })
    ).rejects.toThrow(/immutable/i);

    await expect(
      prisma.registrationHistory.deleteMany({})
    ).rejects.toThrow(/immutable/i);

    await prisma.$disconnect();
  });

  it('authenticates normalized emails with bcrypt, excludes passwordHash, and enforces roles', async () => {
    const now = new Date();
    const orgHash = await bcrypt.hash('OrgPass123!', 10);
    const staffHash = await bcrypt.hash('StaffPass123!', 10);

    const mockPrisma = createMockPrisma([
      {
        id: '11111111-1111-1111-1111-111111111111',
        email: 'organizer@conference.local',
        name: 'Main Organizer',
        passwordHash: orgHash,
        role: 'ORGANIZER',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: '22222222-2222-2222-2222-222222222222',
        email: 'staff@conference.local',
        name: 'Door Staff',
        passwordHash: staffHash,
        role: 'STAFF',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: '33333333-3333-3333-3333-333333333333',
        email: 'inactive@conference.local',
        name: 'Inactive User',
        passwordHash: staffHash,
        role: 'STAFF',
        isActive: false,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const app = createApp({ prisma: mockPrisma, env: TEST_ENV });

    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('ok');

    // Login with uppercase/padded email
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: '  ORGANIZER@Conference.Local ', password: 'OrgPass123!' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.token).toBeTypeOf('string');
    expect(loginRes.body.user.email).toBe('organizer@conference.local');
    expect(loginRes.body.user.passwordHash).toBeUndefined();

    // Inactive user cannot log in
    const inactiveRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'inactive@conference.local', password: 'StaffPass123!' });
    expect(inactiveRes.status).toBe(401);

    // Protected /api/auth/me checks
    const unauthMe = await request(app).get('/api/auth/me');
    expect(unauthMe.status).toBe(401);

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.role).toBe('ORGANIZER');
    expect(meRes.body.user.passwordHash).toBeUndefined();

    // Role authorization middleware check
    const staffLoginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'staff@conference.local', password: 'StaffPass123!' });
    expect(staffLoginRes.status).toBe(200);

    const roleApp = express();
    const authenticate = createAuthenticateMiddleware(mockPrisma, TEST_ENV.JWT_SECRET);
    roleApp.get('/organizer-only', authenticate, requireRole('ORGANIZER'), (_req, res) => {
      res.json({ ok: true });
    });
    roleApp.use(errorHandler);

    const staffBlocked = await request(roleApp)
      .get('/organizer-only')
      .set('Authorization', `Bearer ${staffLoginRes.body.token}`);
    expect(staffBlocked.status).toBe(403);

    const orgAllowed = await request(roleApp)
      .get('/organizer-only')
      .set('Authorization', `Bearer ${loginRes.body.token}`);
    expect(orgAllowed.status).toBe(200);
  });
});
