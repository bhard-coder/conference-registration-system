import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { z } from 'zod';
import { getEnv, type AppEnv } from '../config/env.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';
import { validateRequest } from '../middleware/validate.js';
import { createUserService } from '../services/userService.js';

const createUserBodySchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  role: z.enum([UserRole.ORGANIZER, UserRole.STAFF]).optional(),
});

const listUsersQuerySchema = z.object({
  role: z.enum([UserRole.ORGANIZER, UserRole.STAFF]).optional(),
  activeOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

const userIdParamsSchema = z.object({
  id: z.string().uuid('Invalid user id'),
});

export function createUsersRouter(
  prisma: AppPrismaClient = getPrisma(),
  env: Pick<AppEnv, 'JWT_SECRET'> = getEnv()
) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(prisma, env.JWT_SECRET);
  const userService = createUserService(prisma);

  router.use(authenticate, requireRole(UserRole.ORGANIZER));

  router.post(
    '/',
    validateRequest({ body: createUserBodySchema }),
    async (req, res, next) => {
      try {
        const user = await userService.createStaffUser(req.body);
        res.status(201).json({ user });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    '/',
    validateRequest({ query: listUsersQuerySchema }),
    async (req, res, next) => {
      try {
        const query = req.query as unknown as z.infer<typeof listUsersQuerySchema>;
        const users = await userService.listUsers({
          role: query.role,
          activeOnly: query.activeOnly,
        });
        res.json({ users });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    '/:id/deactivate',
    validateRequest({ params: userIdParamsSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof userIdParamsSchema>;
        const user = await userService.deactivateUser(id, req.user!.id);
        res.json({ user });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    '/:id/activate',
    validateRequest({ params: userIdParamsSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof userIdParamsSchema>;
        const user = await userService.activateUser(id);
        res.json({ user });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
