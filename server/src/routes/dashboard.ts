import { Router } from 'express';
import { getEnv, type AppEnv } from '../config/env.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { createDashboardService } from '../services/dashboardService.js';

export function createDashboardRouter(
  prisma: AppPrismaClient = getPrisma(),
  env: Pick<AppEnv, 'JWT_SECRET' | 'APP_TIMEZONE'> = getEnv()
) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(prisma, env.JWT_SECRET);
  const dashboardService = createDashboardService(prisma, env.APP_TIMEZONE);

  router.use(authenticate);

  router.get('/', async (req, res, next) => {
    try {
      const dashboard = await dashboardService.getDashboard(req.user!);
      res.json(dashboard);
    } catch (error) {
      next(error);
    }
  });

  return router;
}
