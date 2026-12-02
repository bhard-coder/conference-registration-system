import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { z } from 'zod';
import { getEnv, type AppEnv } from '../config/env.js';
import { MAX_SESSION_DURATION_MINUTES } from '../domain/dateValidation.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';
import { validateRequest } from '../middleware/validate.js';
import { createSessionService } from '../services/sessionService.js';

const sessionIdParamSchema = z.object({
  id: z.string().uuid('Invalid session id'),
});

const updateSessionBodySchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    startTime: z.string().datetime({ offset: true }).optional(),
    durationMinutes: z.number().int().min(1).max(MAX_SESSION_DURATION_MINUTES).optional(),
    location: z.string().trim().min(1).max(200).optional(),
    capacity: z.number().int().min(1).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export function createSessionsRouter(
  prisma: AppPrismaClient = getPrisma(),
  env: Pick<AppEnv, 'JWT_SECRET'> = getEnv()
) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(prisma, env.JWT_SECRET);
  const sessionService = createSessionService(prisma);

  router.use(authenticate);

  router.get(
    '/:id',
    validateRequest({ params: sessionIdParamSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof sessionIdParamSchema>;
        const session = await sessionService.getSessionById(id, req.user!);
        res.json({ session });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    '/:id',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: sessionIdParamSchema, body: updateSessionBodySchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof sessionIdParamSchema>;
        const session = await sessionService.updateSession(id, req.body);
        res.json({ session });
      } catch (error) {
        next(error);
      }
    }
  );

  router.delete(
    '/:id',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: sessionIdParamSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof sessionIdParamSchema>;
        await sessionService.deleteSession(id);
        res.status(204).send();
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
