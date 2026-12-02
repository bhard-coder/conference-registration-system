import { Router } from 'express';
import { RegistrationStatus, TicketTier, UserRole } from '@prisma/client';
import { z } from 'zod';
import { getEnv, type AppEnv } from '../config/env.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';
import { validateRequest } from '../middleware/validate.js';
import { createRegistrationService } from '../services/registrationService.js';

const regIdParamSchema = z.object({
  id: z.string().uuid('Invalid registration id'),
});

const statusValues = new Set<string>(Object.values(RegistrationStatus));

const listRegistrationsQuerySchema = z.object({
  search: z.string().trim().max(200).optional(),
  email: z.string().trim().max(255).optional(),
  eventId: z.string().uuid('Invalid eventId').optional(),
  sessionId: z.string().uuid('Invalid sessionId').optional(),
  status: z
    .string()
    .trim()
    .optional()
    .transform((val, ctx) => {
      if (!val) return undefined;
      const parts = val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const p of parts) {
        if (!statusValues.has(p)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Invalid registration status "${p}"`,
          });
          return z.NEVER;
        }
      }
      return parts as RegistrationStatus[];
    }),
  includeArchived: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  sortBy: z.enum(['reservedAt', 'status', 'session']).optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).optional(),
});

const optionalNoteBodySchema = z
  .object({
    note: z.string().trim().max(1000).optional(),
  })
  .optional()
  .default({});

const addNoteBodySchema = z.object({
  note: z.string().trim().min(1, 'Note cannot be empty').max(1000),
});

const updateTicketBodySchema = z.object({
  ticketTier: z.nativeEnum(TicketTier),
});

export function createRegistrationsRouter(
  prisma: AppPrismaClient = getPrisma(),
  env: Pick<AppEnv, 'JWT_SECRET' | 'RESERVATION_HOLD_MINUTES'> = getEnv()
) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(prisma, env.JWT_SECRET);
  const registrationService = createRegistrationService(
    prisma,
    env.RESERVATION_HOLD_MINUTES
  );

  router.use(authenticate);

  router.get(
    '/',
    validateRequest({ query: listRegistrationsQuerySchema }),
    async (req, res, next) => {
      try {
        const query = req.query as unknown as z.infer<
          typeof listRegistrationsQuerySchema
        >;
        const result = await registrationService.listRegistrations(req.user!, query);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    '/:id/confirm',
    validateRequest({ params: regIdParamSchema, body: optionalNoteBodySchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof regIdParamSchema>;
        const registration = await registrationService.transitionRegistration(
          id,
          RegistrationStatus.CONFIRMED,
          req.user!,
          req.body?.note
        );
        res.json({ registration });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    '/:id/check-in',
    validateRequest({ params: regIdParamSchema, body: optionalNoteBodySchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof regIdParamSchema>;
        const registration = await registrationService.transitionRegistration(
          id,
          RegistrationStatus.CHECKED_IN,
          req.user!,
          req.body?.note
        );
        res.json({ registration });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    '/:id/cancel',
    validateRequest({ params: regIdParamSchema, body: optionalNoteBodySchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof regIdParamSchema>;
        const registration = await registrationService.transitionRegistration(
          id,
          RegistrationStatus.CANCELLED,
          req.user!,
          req.body?.note
        );
        res.json({ registration });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    '/:id/history',
    validateRequest({ params: regIdParamSchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof regIdParamSchema>;
        const history = await registrationService.getRegistrationHistory(id, req.user!);
        res.json({ history });
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    '/:id/notes',
    validateRequest({ params: regIdParamSchema, body: addNoteBodySchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof regIdParamSchema>;
        const entry = await registrationService.addRegistrationNote(
          id,
          req.body.note,
          req.user!
        );
        res.status(201).json({ entry });
      } catch (error) {
        next(error);
      }
    }
  );

  router.patch(
    '/:id/ticket',
    requireRole(UserRole.ORGANIZER),
    validateRequest({ params: regIdParamSchema, body: updateTicketBodySchema }),
    async (req, res, next) => {
      try {
        const { id } = req.params as z.infer<typeof regIdParamSchema>;
        const registration = await registrationService.updateRegistrationTicket(
          id,
          req.body.ticketTier,
          req.user!
        );
        res.json({ registration });
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
