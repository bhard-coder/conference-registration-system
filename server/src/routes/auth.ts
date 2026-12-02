import { Router } from 'express';
import { UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { z } from 'zod';
import { getEnv, type AppEnv } from '../config/env.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { validateRequest } from '../middleware/validate.js';
import { normalizeEmail } from '../utils/email.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  role: z.enum([UserRole.ORGANIZER, UserRole.STAFF]).optional(),
});

export function createAuthRouter(
  prisma: AppPrismaClient = getPrisma(),
  env: Pick<AppEnv, 'JWT_SECRET' | 'JWT_EXPIRES_IN'> = getEnv()
) {
  const router = Router();
  const authenticate = createAuthenticateMiddleware(prisma, env.JWT_SECRET);

  router.post(
    '/login',
    validateRequest({ body: loginSchema }),
    async (req, res, next) => {
      try {
        const email = normalizeEmail(req.body.email);
        const password = req.body.password as string;
        const requestedRole = req.body.role as UserRole | undefined;

        const user = await prisma.user.findUnique({
          where: { email },
          select: {
            id: true,
            email: true,
            name: true,
            role: true,
            isActive: true,
            passwordHash: true,
            createdAt: true,
            updatedAt: true,
          },
        });

        if (!user || !user.isActive) {
          throw new UnauthorizedError('Invalid email or password');
        }

        const isValid = await bcrypt.compare(password, user.passwordHash);
        if (!isValid) {
          throw new UnauthorizedError('Invalid email or password');
        }

        if (requestedRole !== undefined && user.role !== requestedRole) {
          throw new ForbiddenError(
            `This account is not registered as ${requestedRole}`
          );
        }

        const token = jwt.sign(
          { sub: user.id, role: user.role },
          env.JWT_SECRET,
          { expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'] }
        );

        const { passwordHash: _omitted, ...safeUser } = user;
        res.json({ token, user: safeUser });
      } catch (error) {
        next(error);
      }
    }
  );

  router.get('/me', authenticate, (req, res) => {
    res.json({ user: req.user });
  });

  return router;
}
