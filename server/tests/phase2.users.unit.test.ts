import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { AppEnv } from '../src/config/env.js';
import type { AppPrismaClient } from '../src/lib/prisma.js';
import { BCRYPT_SALT_ROUNDS } from '../src/services/userService.js';

const TEST_ENV: AppEnv = {
  NODE_ENV: 'test',
  PORT: 4000,
  DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/conference_db_test',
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

interface StoredUser {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: 'ORGANIZER' | 'STAFF';
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function projectRecord<T extends Record<string, unknown>>(
  row: T,
  select?: Record<string, boolean>
) {
  if (!select) return { ...row };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(select)) {
    if (v && k in row) {
      out[k] = row[k];
    }
  }
  return out;
}

function createInMemoryUsersPrisma(initialUsers: StoredUser[]) {
  const users = [...initialUsers];

  const userDelegate = {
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
      return found ? projectRecord(found as unknown as Record<string, unknown>, select) : null;
    },
    async create({
      data,
      select,
    }: {
      data: Omit<StoredUser, 'id' | 'createdAt' | 'updatedAt'>;
      select?: Record<string, boolean>;
    }) {
      const now = new Date();
      const created: StoredUser = {
        id: randomUUID(),
        email: data.email,
        name: data.name,
        passwordHash: data.passwordHash,
        role: data.role,
        isActive: data.isActive ?? true,
        createdAt: now,
        updatedAt: now,
      };
      users.push(created);
      return projectRecord(created as unknown as Record<string, unknown>, select);
    },
    async findMany({
      where,
      select,
    }: {
      where?: { role?: 'ORGANIZER' | 'STAFF'; isActive?: boolean };
      select?: Record<string, boolean>;
    }) {
      return users
        .filter((u) => {
          if (where?.role !== undefined && u.role !== where.role) return false;
          if (where?.isActive !== undefined && u.isActive !== where.isActive) return false;
          return true;
        })
        .map((u) => projectRecord(u as unknown as Record<string, unknown>, select));
    },
    async count({ where }: { where?: { role?: 'ORGANIZER' | 'STAFF'; isActive?: boolean } }) {
      return users.filter((u) => {
        if (where?.role !== undefined && u.role !== where.role) return false;
        if (where?.isActive !== undefined && u.isActive !== where.isActive) return false;
        return true;
      }).length;
    },
    async update({
      where,
      data,
      select,
    }: {
      where: { id: string };
      data: Partial<StoredUser>;
      select?: Record<string, boolean>;
    }) {
      const idx = users.findIndex((u) => u.id === where.id);
      if (idx === -1) throw new Error('Not found');
      users[idx] = { ...users[idx], ...data, updatedAt: new Date() };
      return projectRecord(users[idx] as unknown as Record<string, unknown>, select);
    },
  };

  const prisma = {
    user: userDelegate,
    async $transaction<T>(fn: (tx: typeof prisma) => Promise<T>): Promise<T> {
      return fn(prisma);
    },
  } as unknown as AppPrismaClient;

  return { prisma, users };
}

describe('Phase 2.1 Unit — Staff Provisioning, RBAC & User Deactivation', () => {
  it('provisions STAFF with normalized email and 12 bcrypt rounds, rejects ORGANIZER assignment, and blocks duplicates', async () => {
    const now = new Date();
    const orgId = '11111111-1111-4111-8111-111111111111';
    const orgHash = await bcrypt.hash('OrgSecret123!', 12);

    const { prisma, users } = createInMemoryUsersPrisma([
      {
        id: orgId,
        email: 'organizer@conference.local',
        name: 'Lead Organizer',
        passwordHash: orgHash,
        role: 'ORGANIZER',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const app = createApp({ prisma, env: TEST_ENV });

    const orgLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'organizer@conference.local', password: 'OrgSecret123!' });
    expect(orgLogin.status).toBe(200);
    expect(orgLogin.body.user.passwordHash).toBeUndefined();
    const orgToken = orgLogin.body.token as string;

    // Organizer cannot create an ORGANIZER user
    const escalateRes = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Second Org',
        email: 'second-org@conference.local',
        password: 'StrongPassword123!',
        role: 'ORGANIZER',
      });
    expect(escalateRes.status).toBe(403);

    // Organizer creates STAFF user with whitespace + mixed case email
    const createStaffRes = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: '  Front Desk Staff  ',
        email: '  Staff.One@Conference.Local ',
        password: 'StaffPassword123!',
      });
    expect(createStaffRes.status).toBe(201);
    expect(createStaffRes.body.user.email).toBe('staff.one@conference.local');
    expect(createStaffRes.body.user.name).toBe('Front Desk Staff');
    expect(createStaffRes.body.user.role).toBe('STAFF');
    expect(createStaffRes.body.user.isActive).toBe(true);
    expect(createStaffRes.body.user.passwordHash).toBeUndefined();

    const storedStaff = users.find((u) => u.email === 'staff.one@conference.local');
    expect(storedStaff).toBeDefined();
    expect(bcrypt.getRounds(storedStaff!.passwordHash)).toBe(BCRYPT_SALT_ROUNDS);

    // Duplicate email (different casing) returns 409
    const dupRes = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Duplicate Staff',
        email: 'staff.one@CONFERENCE.local',
        password: 'StaffPassword123!',
      });
    expect(dupRes.status).toBe(409);

    // Staff logs in and accesses /api/auth/me
    const staffLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'STAFF.ONE@conference.local', password: 'StaffPassword123!' });
    expect(staffLogin.status).toBe(200);
    expect(staffLogin.body.user.role).toBe('STAFF');
    expect(staffLogin.body.user.passwordHash).toBeUndefined();
    const staffToken = staffLogin.body.token as string;

    const staffMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffMe.status).toBe(200);
    expect(staffMe.body.user.email).toBe('staff.one@conference.local');
    expect(staffMe.body.user.role).toBe('STAFF');
    expect(staffMe.body.user.passwordHash).toBeUndefined();

    // Staff receives 403 on all Organizer-only /api/users routes
    expect(
      (
        await request(app)
          .get('/api/users')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/users')
          .set('Authorization', `Bearer ${staffToken}`)
          .send({
            name: 'Unauthorized',
            email: 'unauth@conference.local',
            password: 'Password123!',
          })
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/users/${orgId}/deactivate`)
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(403);

    // Public signup remains unavailable
    expect(
      (
        await request(app).post('/api/auth/register').send({
          name: 'Public',
          email: 'public@example.com',
          password: 'Password123!',
        })
      ).status
    ).toBe(404);
  });

  it('filters users by role/activeOnly, protects last organizer, and immediately invalidates deactivated staff tokens', async () => {
    const now = new Date();
    const org1Id = '11111111-1111-4111-8111-111111111111';
    const org2Id = '22222222-2222-4222-8222-222222222222';
    const staffId = '33333333-3333-4333-8333-333333333333';
    const hash = await bcrypt.hash('SharedTestPass123!', 12);

    const { prisma } = createInMemoryUsersPrisma([
      {
        id: org1Id,
        email: 'org1@conference.local',
        name: 'Org One',
        passwordHash: hash,
        role: 'ORGANIZER',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: org2Id,
        email: 'org2@conference.local',
        name: 'Org Two',
        passwordHash: hash,
        role: 'ORGANIZER',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: staffId,
        email: 'staff@conference.local',
        name: 'Staff Member',
        passwordHash: hash,
        role: 'STAFF',
        isActive: true,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const app = createApp({ prisma, env: TEST_ENV });

    const org1Token = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'org1@conference.local', password: 'SharedTestPass123!' })
    ).body.token as string;

    const org2Token = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'org2@conference.local', password: 'SharedTestPass123!' })
    ).body.token as string;

    const staffToken = (
      await request(app)
        .post('/api/auth/login')
        .send({ email: 'staff@conference.local', password: 'SharedTestPass123!' })
    ).body.token as string;

    // Self-deactivation rejected
    const selfDeactivate = await request(app)
      .patch(`/api/users/${org1Id}/deactivate`)
      .set('Authorization', `Bearer ${org1Token}`);
    expect(selfDeactivate.status).toBe(409);

    // Deactivating Org Two succeeds while Org One remains active
    const deactivateOrg2 = await request(app)
      .patch(`/api/users/${org2Id}/deactivate`)
      .set('Authorization', `Bearer ${org1Token}`);
    expect(deactivateOrg2.status).toBe(200);
    expect(deactivateOrg2.body.user.isActive).toBe(false);
    expect(deactivateOrg2.body.user.passwordHash).toBeUndefined();

    // Deactivated Org Two token is immediately rejected
    const org2Attempt = await request(app)
      .patch(`/api/users/${org1Id}/deactivate`)
      .set('Authorization', `Bearer ${org2Token}`);
    expect(org2Attempt.status).toBe(401);

    // Last active organizer cannot be deactivated even by another service caller
    const { createUserService } = await import('../src/services/userService.js');
    const service = createUserService(prisma);
    await expect(service.deactivateUser(org1Id, org2Id)).rejects.toThrow(
      /last active organizer/i
    );

    // Deactivate staff member
    const deactivateStaff = await request(app)
      .patch(`/api/users/${staffId}/deactivate`)
      .set('Authorization', `Bearer ${org1Token}`);
    expect(deactivateStaff.status).toBe(200);
    expect(deactivateStaff.body.user.isActive).toBe(false);
    expect(deactivateStaff.body.user.passwordHash).toBeUndefined();

    // Deactivated staff cannot use existing token or log in again
    expect(
      (
        await request(app)
          .get('/api/auth/me')
          .set('Authorization', `Bearer ${staffToken}`)
      ).status
    ).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/auth/login')
          .send({ email: 'staff@conference.local', password: 'SharedTestPass123!' })
      ).status
    ).toBe(401);

    // List filters (role & activeOnly=true/false)
    const activeStaffRes = await request(app)
      .get('/api/users?role=STAFF&activeOnly=true')
      .set('Authorization', `Bearer ${org1Token}`);
    expect(activeStaffRes.status).toBe(200);
    expect(activeStaffRes.body.users).toHaveLength(0);

    const allStaffRes = await request(app)
      .get('/api/users?role=STAFF&activeOnly=false')
      .set('Authorization', `Bearer ${org1Token}`);
    expect(allStaffRes.status).toBe(200);
    expect(allStaffRes.body.users).toHaveLength(1);
    expect(allStaffRes.body.users[0].passwordHash).toBeUndefined();
  });
});
