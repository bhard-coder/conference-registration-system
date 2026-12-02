import { Router } from 'express';
import { z } from 'zod';
import { getEnv, type AppEnv } from '../config/env.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { validateRequest } from '../middleware/validate.js';
import { createWaitlistService } from '../services/waitlistService.js';

const waitlistIdParamSchema = z.object({
  id: z.string().uuid('Invalid waitlist entry id'),
});

export function createWaitlistRouter(
  prisma: AppPrismaClient = getPrisma(),
  env: Pick<AppEnv, 'JWT_SECRET' | 'RESERVATION_HOLD_MINUTES'> = getEnv()
) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(prisma, env.JWT_SECRET);
  const waitlistService = createWaitlistService(
    prisma,
    env.RESERVATION_HOLD_MINUTES
  );

  router.use(authenticate);

  router.post(
    '/:id/promote',
    validateRequest({ params: waitlistIdParamSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof waitlistIdParamSchema>;
        const result = await waitlistService.promoteWaitlistEntry(id, req.user!);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.delete(
    '/:id',
    validateRequest({ params: waitlistIdParamSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof waitlistIdParamSchema>;
        const result = await waitlistService.removeWaitlistEntry(id, req.user!);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
