import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { AppError } from '../utils/errors.js';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        error: {
          code: 'CONFLICT',
          message: 'A conflicting record already exists',
        },
      });
    }
    if (err.code === 'P2003') {
      return res.status(409).json({
        error: {
          code: 'REFERENTIAL_INTEGRITY_VIOLATION',
          message: 'Operation violates referential integrity constraints',
        },
      });
    }
  }

  const isProd = process.env.NODE_ENV === 'production';
  const message =
    !isProd && err instanceof Error ? err.message : 'Internal server error';

  return res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message,
    },
  });
}
