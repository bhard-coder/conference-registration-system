import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seedInitialOrganizer } from '../prisma/seed.js';
import { createApp } from '../src/app.js';
import type { AppEnv } from '../src/config/env.js';
import type { AppPrismaClient } from '../src/lib/prisma.js';
import { BCRYPT_SALT_ROUNDS, createUserService } from '../src/services/userService.js';
import { prepareIsolatedTestSchema } from './helpers/testDb.js';

let prisma: AppPrismaClient;
let app: Express;
let testDatabaseUrl = '';
let testDatabaseName = '';

const TEST_ORG_EMAIL = 'organizer.phase2@conference.local';
const TEST_ORG_PASSWORD = 'OrganizerTestPass123!';

describe('Phase 2.1 DB Integration — Staff Provisioning, Login, RBAC & Deactivation', () => {
  beforeAll(async () => {
    const setup = await prepareIsolatedTestSchema('phase2_users_test');
    prisma = setup.prisma;
    testDatabaseUrl = setup.databaseUrl;
    testDatabaseName = setup.databaseName;

    expect(testDatabaseName).toBe('conference_db_test');

    const env: AppEnv = {
      NODE_ENV: 'test',
      PORT: 4000,
      DATABASE_URL: testDatabaseUrl,
      JWT_SECRET: 'phase2-integration-jwt-secret-min-32-chars',
      JWT_EXPIRES_IN: '1h',
      CORS_ORIGIN: 'http://localhost:5173',
      RESERVATION_HOLD_MINUTES: 30,
      EXPIRY_CRON_SCHEDULE: '* * * * *',
      APP_TIMEZONE: 'UTC',
      SEED_ORGANIZER_NAME: 'Seed Organizer',
      SEED_ORGANIZER_EMAIL: TEST_ORG_EMAIL,
      SEED_ORGANIZER_PASSWORD: TEST_ORG_PASSWORD,
    };

    await seedInitialOrganizer(prisma, {
      name: env.SEED_ORGANIZER_NAME,
      email: TEST_ORG_EMAIL,
      password: TEST_ORG_PASSWORD,
    });

    app = createApp({ prisma, env });
  }, 30_000);

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it('preserves Phase 1 health, Organizer login, and /api/auth/me', async () => {
    const healthRes = await request(app).get('/api/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.status).toBe('ok');

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_ORG_EMAIL, password: TEST_ORG_PASSWORD });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.token).toBeTypeOf('string');
    expect(loginRes.body.user.role).toBe('ORGANIZER');
    expect(loginRes.body.user.passwordHash).toBeUndefined();

    const meRes = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${loginRes.body.token}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.user.email).toBe(TEST_ORG_EMAIL);
    expect(meRes.body.user.passwordHash).toBeUndefined();
  });

  it('enforces full Phase 2.1 Staff provisioning, login, RBAC, duplicate checks, last-organizer guard, and token invalidation', async () => {
    // 1. Organizer logs in
    const orgLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_ORG_EMAIL, password: TEST_ORG_PASSWORD });
    expect(orgLogin.status).toBe(200);
    const orgToken = orgLogin.body.token as string;
    const orgId = orgLogin.body.user.id as string;

    // 2. Public registration remains unavailable
    const publicRegister = await request(app).post('/api/auth/register').send({
      name: 'Public User',
      email: 'public@example.com',
      password: 'Password123!',
    });
    expect(publicRegister.status).toBe(404);

    // 3. Organizer cannot provision an ORGANIZER via POST /api/users
    const assignOrgAttempt = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Rogue Organizer',
        email: 'rogue@conference.local',
        password: 'Password123!',
        role: 'ORGANIZER',
      });
    expect(assignOrgAttempt.status).toBe(403);

    // 4. Organizer creates STAFF account with mixed-case / whitespace email
    const createStaff = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Check-In Staff One',
        email: '  Staff.Alpha@Conference.Local ',
        password: 'StaffPassword123!',
      });
    expect(createStaff.status).toBe(201);
    expect(createStaff.body.user.email).toBe('staff.alpha@conference.local');
    expect(createStaff.body.user.role).toBe('STAFF');
    expect(createStaff.body.user.isActive).toBe(true);
    expect(createStaff.body.user.passwordHash).toBeUndefined();
    const staffId = createStaff.body.user.id as string;

    // Verify passwordHash in PostgreSQL uses 12 bcrypt rounds
    const rawUser = await prisma.user.findUniqueOrThrow({
      where: { id: staffId },
      select: { passwordHash: true },
    });
    expect(bcrypt.getRounds(rawUser.passwordHash)).toBe(BCRYPT_SALT_ROUNDS);

    // 5. Duplicate email (case variant) returns 409
    const dupStaff = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${orgToken}`)
      .send({
        name: 'Duplicate Staff',
        email: 'STAFF.ALPHA@conference.local',
        password: 'AnotherPassword123!',
      });
    expect(dupStaff.status).toBe(409);

    // 6. Staff logs in and receives JWT
    const staffLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'staff.alpha@CONFERENCE.local', password: 'StaffPassword123!' });
    expect(staffLogin.status).toBe(200);
    expect(staffLogin.body.token).toBeTypeOf('string');
    expect(staffLogin.body.user.role).toBe('STAFF');
    expect(staffLogin.body.user.passwordHash).toBeUndefined();
    const staffToken = staffLogin.body.token as string;

    // 7. Staff accesses /api/auth/me
    const staffMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffMe.status).toBe(200);
    expect(staffMe.body.user.id).toBe(staffId);
    expect(staffMe.body.user.role).toBe('STAFF');
    expect(staffMe.body.user.passwordHash).toBeUndefined();

    // 8. Staff receives 403 on Organizer-only endpoints
    const staffListUsers = await request(app)
      .get('/api/users')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffListUsers.status).toBe(403);

    const staffCreateUser = await request(app)
      .post('/api/users')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        name: 'Blocked Staff',
        email: 'blocked@conference.local',
        password: 'Password123!',
      });
    expect(staffCreateUser.status).toBe(403);

    const staffDeactivateUser = await request(app)
      .patch(`/api/users/${orgId}/deactivate`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffDeactivateUser.status).toBe(403);

    const staffActivateUser = await request(app)
      .patch(`/api/users/${orgId}/activate`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(staffActivateUser.status).toBe(403);

    // 9. GET /api/users filters by role and activeOnly without leaking passwordHash
    const listStaff = await request(app)
      .get('/api/users?role=STAFF&activeOnly=true')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(listStaff.status).toBe(200);
    expect(listStaff.body.users).toHaveLength(1);
    expect(listStaff.body.users[0].id).toBe(staffId);
    expect(listStaff.body.users[0].passwordHash).toBeUndefined();

    // 10. Self-deactivation rejected with 409
    const selfDeactivate = await request(app)
      .patch(`/api/users/${orgId}/deactivate`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(selfDeactivate.status).toBe(409);

    // 11. Last active Organizer cannot be deactivated (409)
    const userService = createUserService(prisma);
    await expect(userService.deactivateUser(orgId, staffId)).rejects.toThrow(
      /last active organizer/i
    );

    // Also verify via HTTP when a second organizer exists, deactivating one succeeds, then the last is protected
    const secondOrg = await prisma.user.create({
      data: {
        name: 'Second Organizer',
        email: 'second.org.phase2@conference.local',
        passwordHash: await bcrypt.hash('SecondOrgPass123!', 12),
        role: 'ORGANIZER',
        isActive: true,
      },
      select: { id: true },
    });
    const deactivateSecondOrg = await request(app)
      .patch(`/api/users/${secondOrg.id}/deactivate`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(deactivateSecondOrg.status).toBe(200);
    expect(deactivateSecondOrg.body.user.isActive).toBe(false);
    expect(deactivateSecondOrg.body.user.passwordHash).toBeUndefined();

    await expect(userService.deactivateUser(orgId, secondOrg.id)).rejects.toThrow(
      /last active organizer/i
    );

    // 12. Deactivate Staff -> immediately invalidates existing JWT and blocks login
    const deactivateStaff = await request(app)
      .patch(`/api/users/${staffId}/deactivate`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(deactivateStaff.status).toBe(200);
    expect(deactivateStaff.body.user.isActive).toBe(false);
    expect(deactivateStaff.body.user.passwordHash).toBeUndefined();

    const deactivatedMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(deactivatedMe.status).toBe(401);

    const deactivatedLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'staff.alpha@conference.local', password: 'StaffPassword123!' });
    expect(deactivatedLogin.status).toBe(401);

    // 13. activeOnly=true excludes deactivated staff; activeOnly=false includes them
    const activeOnlyStaff = await request(app)
      .get('/api/users?role=STAFF&activeOnly=true')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(activeOnlyStaff.status).toBe(200);
    expect(activeOnlyStaff.body.users).toHaveLength(0);

    const inactiveIncluded = await request(app)
      .get('/api/users?role=STAFF&activeOnly=false')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(inactiveIncluded.status).toBe(200);
    expect(inactiveIncluded.body.users).toHaveLength(1);
    expect(inactiveIncluded.body.users[0].isActive).toBe(false);
    expect(inactiveIncluded.body.users[0].passwordHash).toBeUndefined();

    // 14. Reactivate Staff -> activeOnly includes them and login + /api/auth/me succeed again
    const reactivateStaff = await request(app)
      .patch(`/api/users/${staffId}/activate`)
      .set('Authorization', `Bearer ${orgToken}`);
    expect(reactivateStaff.status).toBe(200);
    expect(reactivateStaff.body.user.isActive).toBe(true);
    expect(reactivateStaff.body.user.passwordHash).toBeUndefined();

    const activeAfterReactivation = await request(app)
      .get('/api/users?role=STAFF&activeOnly=true')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(activeAfterReactivation.status).toBe(200);
    expect(activeAfterReactivation.body.users).toHaveLength(1);
    expect(activeAfterReactivation.body.users[0].id).toBe(staffId);

    const reactivatedLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'staff.alpha@conference.local', password: 'StaffPassword123!' });
    expect(reactivatedLogin.status).toBe(200);
    const reactivatedMe = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${reactivatedLogin.body.token}`);
    expect(reactivatedMe.status).toBe(200);

    // Non-existent user activation returns 404
    const missingActivate = await request(app)
      .patch('/api/users/00000000-0000-0000-0000-000000000000/activate')
      .set('Authorization', `Bearer ${orgToken}`);
    expect(missingActivate.status).toBe(404);
  });
});
