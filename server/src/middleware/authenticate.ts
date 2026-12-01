import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { UserRole } from '@prisma/client';
import { getEnv } from '../config/env.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { SAFE_USER_SELECT } from '../types/auth.js';
import { UnauthorizedError } from '../utils/errors.js';

export interface JwtPayload {
  sub: string;
  role: UserRole;
}

export function createAuthenticateMiddleware(
  prisma: AppPrismaClient = getPrisma(),
  jwtSecret: string = getEnv().JWT_SECRET
) {
  return async function authenticate(req: Request, _res: Response, next: NextFunction) {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new UnauthorizedError('Missing or malformed authorization header');
      }

      const token = authHeader.slice('Bearer '.length).trim();
      if (!token) {
        throw new UnauthorizedError('Authentication token is required');
      }

      let decoded: JwtPayload;
      try {
        decoded = jwt.verify(token, jwtSecret) as JwtPayload;
      } catch {
        throw new UnauthorizedError('Invalid or expired authentication token');
      }

      if (!decoded?.sub) {
        throw new UnauthorizedError('Invalid authentication token payload');
      }

      const user = await prisma.user.findUnique({
        where: { id: decoded.sub },
        select: SAFE_USER_SELECT,
      });

      if (!user || !user.isActive) {
        throw new UnauthorizedError('User account is inactive or no longer exists');
      }

      req.user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}
