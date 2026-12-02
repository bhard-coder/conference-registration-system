import { Router, type NextFunction, type Request, type Response } from 'express';
import { TicketTier, UserRole } from '@prisma/client';
import multer from 'multer';
import { z } from 'zod';
import { getEnv, type AppEnv } from '../config/env.js';
import { MAX_SESSION_DURATION_MINUTES } from '../domain/dateValidation.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';
import { validateRequest } from '../middleware/validate.js';
import { createCsvService } from '../services/csvService.js';
import { createRegistrationService } from '../services/registrationService.js';
import { createSessionService } from '../services/sessionService.js';
import { createWaitlistService } from '../services/waitlistService.js';
import { BadRequestError } from '../utils/errors.js';

const sessionIdParamSchema = z.object({
  id: z.string().uuid('Invalid session id'),
});

const sessionRegParamSchema = z.object({
  sessionId: z.string().uuid('Invalid session id'),
});

const staffUnassignParamSchema = z.object({
  id: z.string().uuid('Invalid session id'),
  userId: z.string().uuid('Invalid user id'),
});

const listSessionsQuerySchema = z.object({
  eventId: z.string().uuid('Invalid event id').optional(),
  includeArchived: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

const updateSessionBodySchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    startTime: z.string().datetime({ offset: true }).optional(),
    durationMinutes: z.number().int().min(1).max(MAX_SESSION_DURATION_MINUTES).optional(),
    location: z.string().trim().min(1).max(200).optional(),
    capacity: z.number().int().min(1).optional(),
    reservationHoldMinutes: z.number().int().min(1).max(10080).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

const assignStaffBodySchema = z.object({
  userId: z.string().uuid('Invalid user id'),
});

const createRegistrationBodySchema = z.object({
  attendeeName: z.string().trim().min(1).max(150),
  attendeeEmail: z.string().trim().email().max(255),
  ticketTier: z.nativeEnum(TicketTier).optional(),
  note: z.string().trim().max(1000).optional(),
});

export function createSessionsRouter(
  prisma: AppPrismaClient = getPrisma(),
  env: Pick<AppEnv, 'JWT_SECRET' | 'RESERVATION_HOLD_MINUTES'> = getEnv()
) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(prisma, env.JWT_SECRET);
  const sessionService = createSessionService(prisma, env.RESERVATION_HOLD_MINUTES);
  const registrationService = createRegistrationService(
    prisma,
    env.RESERVATION_HOLD_MINUTES
  );
  const csvService = createCsvService(prisma, env.RESERVATION_HOLD_MINUTES);
  const waitlistService = createWaitlistService(
    prisma,
    env.RESERVATION_HOLD_MINUTES
  );

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 2 * 1024 * 1024 },
  });

  const handleCsvUpload = (req: Request, res: Response, next: NextFunction) => {
    upload.single('file')(req, res, (err: unknown) => {
      if (err) {
        return next(
          new BadRequestError(
            err instanceof Error ? err.message : 'Invalid CSV file upload'
          )
        );
      }
      return next();
    });
  };

  router.use(authenticate);

  router.get(
    '/',
    validateRequest({ query: listSessionsQuerySchema }),
    async (req, res, next) => {
      try {
        const query = req.query as unknown as z.infer<typeof listSessionsQuerySchema>;
        const sessions = await sessionService.listSessions(req.user!, {
          eventId: query.eventId,
          includeArchived: query.includeArchived,
        });
        res.json({ sessions });
      } catch (error) {
        next(error);
      }
    }
  );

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

  router.get(
    '/:id/staff',
    validateRequest({ params: sessionIdParamSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof sessionIdParamSchema>;
        const staff = await sessionService.listSessionStaff(id, req.user!);
        res.json({ staff });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    '/:id/staff',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: sessionIdParamSchema, body: assignStaffBodySchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof sessionIdParamSchema>;
        const assignment = await sessionService.assignStaff(
          id,
          req.body.userId,
          req.user!.id
        );
        res.status(201).json({ assignment });
      } catch (error) {
        next(error);
      }
    }
  );

  router.delete(
    '/:id/staff/:userId',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: staffUnassignParamSchema }),
    async (req, res, next) => {
      try {
        const { id, userId } = req.params as z.infer<typeof staffUnassignParamSchema>;
        await sessionService.unassignStaff(id, userId);
        res.status(204).send();
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    '/:sessionId/registrations',
    validateRequest({
      params: sessionRegParamSchema,
      body: createRegistrationBodySchema,
    }),
    async (req, res, next) => {
      try {
        const { sessionId } = req.params as z.infer<typeof sessionRegParamSchema>;
        const registration = await registrationService.createRegistration(
          sessionId,
          req.body,
          req.user!
        );
        res.status(201).json({ registration });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    '/:sessionId/registrations/import',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: sessionRegParamSchema }),
    handleCsvUpload,
    async (req, res, next) => {
      try {
        if (!req.file) {
          throw new BadRequestError('CSV file is required under field "file"');
        }
        const { sessionId } = req.params as z.infer<typeof sessionRegParamSchema>;
        const result = await csvService.importSessionRegistrationsCsv(
          sessionId,
          req.file.buffer,
          req.user!
        );
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    '/:sessionId/registrations/export',
    validateRequest({ params: sessionRegParamSchema }),
    async (req, res, next) => {
      try {
        const { sessionId } = req.params as z.infer<typeof sessionRegParamSchema>;
        const csv = await csvService.exportSessionRegistrationsCsv(
          sessionId,
          req.user!
        );
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="session-${sessionId}-checkin-sheet.csv"`
        );
        res.send(csv);
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    '/:id/waitlist',
    validateRequest({ params: sessionIdParamSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof sessionIdParamSchema>;
        const entries = await waitlistService.listSessionWaitlist(id, req.user!);
        res.json({ entries });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    '/:id/waitlist',
    validateRequest({
      params: sessionIdParamSchema,
      body: createRegistrationBodySchema,
    }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof sessionIdParamSchema>;
        const entry = await waitlistService.addToWaitlist(
          id,
          req.body,
          req.user!
        );
        res.status(201).json({ entry });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
