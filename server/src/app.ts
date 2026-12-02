import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { getEnv, type AppEnv } from './config/env.js';
import { getPrisma, type AppPrismaClient } from './lib/prisma.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createAlertsRouter } from './routes/alerts.js';
import { createAuthRouter } from './routes/auth.js';
import { createDashboardRouter } from './routes/dashboard.js';
import { createEventsRouter } from './routes/events.js';
import { createHealthRouter } from './routes/health.js';
import { createRegistrationsRouter } from './routes/registrations.js';
import { createSessionsRouter } from './routes/sessions.js';
import { createUsersRouter } from './routes/users.js';
import { createWaitlistRouter } from './routes/waitlist.js';
import { NotFoundError } from './utils/errors.js';

export interface CreateAppOptions {
  prisma?: AppPrismaClient;
  env?: AppEnv;
}

export function createApp(options: CreateAppOptions = {}) {
  const env = options.env ?? getEnv();
  const prisma = options.prisma ?? getPrisma();

  const app = express();
  app.use(helmet());
  app.use(cors({ origin: env.CORS_ORIGIN }));
  app.use(express.json({ limit: '1mb' }));

  app.use('/api/health', createHealthRouter());
  app.use('/api/auth', createAuthRouter(prisma, env));
  app.use('/api/users', createUsersRouter(prisma, env));
  app.use('/api/events', createEventsRouter(prisma, env));
  app.use('/api/sessions', createSessionsRouter(prisma, env));
  app.use('/api/registrations', createRegistrationsRouter(prisma, env));
  app.use('/api/waitlist', createWaitlistRouter(prisma, env));
  app.use('/api/alerts', createAlertsRouter(prisma, env));
  app.use('/api/dashboard', createDashboardRouter(prisma, env));

  app.use((_req, _res, next) => {
    next(new NotFoundError('Endpoint not found'));
  });

  app.use(errorHandler);
  return app;
}
