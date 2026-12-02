import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { z } from 'zod';
import { getEnv, type AppEnv } from '../config/env.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';
import { validateRequest } from '../middleware/validate.js';
import { createAlertService } from '../services/alertService.js';

const dismissParamsSchema = z.object({
  sessionId: z.string().uuid('Invalid sessionId'),
});

export function createAlertsRouter(
  prisma: AppPrismaClient = getPrisma(),
  env: Pick<AppEnv, 'JWT_SECRET'> = getEnv()
) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(prisma, env.JWT_SECRET);
  const alertService = createAlertService(prisma);

  router.use(authenticate);

  router.get('/', async (req, res, next) => {
    try {
      const result = await alertService.listActiveAlerts(req.user!);
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  router.post(
    '/:sessionId/dismiss',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: dismissParamsSchema }),
    async (req, res, next) => {
      try {
        const { sessionId } = req.params as z.infer<typeof dismissParamsSchema>;
        const alert = await alertService.dismissAlert(sessionId, req.user!.id);
        res.json({ alert });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
