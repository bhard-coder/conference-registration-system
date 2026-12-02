import { Router } from 'express';
import { UserRole } from '@prisma/client';
import { z } from 'zod';
import { getEnv, type AppEnv } from '../config/env.js';
import { MAX_SESSION_DURATION_MINUTES } from '../domain/dateValidation.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';
import { validateRequest } from '../middleware/validate.js';
import { createEventService } from '../services/eventService.js';
import { createSessionService } from '../services/sessionService.js';

const calendarDateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

const eventIdParamSchema = z.object({
  id: z.string().uuid('Invalid event id'),
});

const eventIdNestedParamSchema = z.object({
  eventId: z.string().uuid('Invalid event id'),
});

const listEventsQuerySchema = z.object({
  includeArchived: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  archivedOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

const createEventBodySchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(5000),
  timezone: z.string().trim().min(1).max(100),
  startDate: calendarDateString,
  endDate: calendarDateString,
  venue: z.string().trim().min(1).max(300),
});

const updateEventBodySchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().trim().min(1).max(5000).optional(),
    timezone: z.string().trim().min(1).max(100).optional(),
    startDate: calendarDateString.optional(),
    endDate: calendarDateString.optional(),
    venue: z.string().trim().min(1).max(300).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

const createSessionBodySchema = z.object({
  title: z.string().trim().min(1).max(200),
  startTime: z.string().datetime({ offset: true }),
  durationMinutes: z.number().int().min(1).max(MAX_SESSION_DURATION_MINUTES),
  location: z.string().trim().min(1).max(200),
  capacity: z.number().int().min(1),
  reservationHoldMinutes: z.number().int().min(1).max(10080).nullable().optional(),
});

export function createEventsRouter(
  prisma: AppPrismaClient = getPrisma(),
  env: Pick<AppEnv, 'JWT_SECRET'> & Partial<Pick<AppEnv, 'RESERVATION_HOLD_MINUTES'>> = getEnv()
) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(prisma, env.JWT_SECRET);
  const eventService = createEventService(prisma, env.RESERVATION_HOLD_MINUTES);
  const sessionService = createSessionService(prisma, env.RESERVATION_HOLD_MINUTES);

  router.use(authenticate);

  router.get(
    '/',
    validateRequest({ query: listEventsQuerySchema }),
    async (req, res, next) => {
      try {
        const query = req.query as unknown as z.infer<typeof listEventsQuerySchema>;
        const events = await eventService.listEvents(req.user!, {
          includeArchived: query.includeArchived,
          archivedOnly: query.archivedOnly,
        });
        res.json({ events });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    '/',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ body: createEventBodySchema }),
    async (req, res, next) => {
      try {
        const event = await eventService.createEvent(req.body);
        res.status(201).json({ event });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    '/:id',
    validateRequest({ params: eventIdParamSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof eventIdParamSchema>;
        const event = await eventService.getEventById(id, req.user!);
        res.json({ event });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    '/:id',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: eventIdParamSchema, body: updateEventBodySchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof eventIdParamSchema>;
        const event = await eventService.updateEvent(id, req.body);
        res.json({ event });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    '/:id/archive',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: eventIdParamSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof eventIdParamSchema>;
        const event = await eventService.archiveEvent(id);
        res.json({ event });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    '/:id/restore',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: eventIdParamSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof eventIdParamSchema>;
        const event = await eventService.restoreEvent(id);
        res.json({ event });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    '/:eventId/sessions',
    validateRequest({ params: eventIdNestedParamSchema }),
    async (req, res, next) => {
      try {
        const { eventId } = req.params as z.infer<typeof eventIdNestedParamSchema>;
        const sessions = await sessionService.listEventSessions(eventId, req.user!);
        res.json({ sessions });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    '/:eventId/sessions',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: eventIdNestedParamSchema, body: createSessionBodySchema }),
    async (req, res, next) => {
      try {
        const { eventId } = req.params as z.infer<typeof eventIdNestedParamSchema>;
        const session = await sessionService.createSession(eventId, req.body);
        res.status(201).json({ session });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
