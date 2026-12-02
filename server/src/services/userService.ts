import bcrypt from 'bcryptjs';
import { Prisma, UserRole } from '@prisma/client';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import { SAFE_USER_SELECT, type SafeUser } from '../types/auth.js';
import { normalizeEmail } from '../utils/email.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/errors.js';

export const BCRYPT_SALT_ROUNDS = 12;

export interface CreateStaffUserInput {
  name: string;
  email: string;
  password: string;
  role?: UserRole;
}

export interface ListUsersFilters {
  role?: UserRole;
  activeOnly?: boolean;
}

export function createUserService(prisma: AppPrismaClient = getPrisma()) {
  async function createStaffUser(input: CreateStaffUserInput): Promise<SafeUser> {
    if (input.role !== undefined && input.role !== UserRole.STAFF) {
      throw new ForbiddenError(
        'Only STAFF accounts can be provisioned; assigning ORGANIZER privileges is not allowed'
      );
    }

    const email = normalizeEmail(input.email);
    const name = input.name.trim();

    const existing = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictError('A user with this email already exists');
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_SALT_ROUNDS);

    try {
      return await prisma.user.create({
        data: {
          name,
          email,
          passwordHash,
          role: UserRole.STAFF,
          isActive: true,
        },
        select: SAFE_USER_SELECT,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictError('A user with this email already exists');
      }
      throw error;
    }
  }

  async function listUsers(filters: ListUsersFilters = {}): Promise<SafeUser[]> {
    return prisma.user.findMany({
      where: {
        ...(filters.role !== undefined ? { role: filters.role } : {}),
        ...(filters.activeOnly === true ? { isActive: true } : {}),
      },
      select: SAFE_USER_SELECT,
      orderBy: { createdAt: 'asc' },
    });
  }

  async function deactivateUser(
    targetUserId: string,
    actorUserId: string
  ): Promise<SafeUser> {
    if (targetUserId === actorUserId) {
      throw new ConflictError('You cannot deactivate your own account');
    }

    return prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: SAFE_USER_SELECT,
      });

      if (!target) {
        throw new NotFoundError('User not found');
      }

      if (!target.isActive) {
        return target;
      }

      if (target.role === UserRole.ORGANIZER) {
        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`
            SELECT id FROM "User"
            WHERE role = 'ORGANIZER' AND "isActive" = true
            ORDER BY id ASC
            FOR UPDATE
          `;
        }

        const activeOrganizerCount = await tx.user.count({
          where: { role: UserRole.ORGANIZER, isActive: true },
        });

        if (activeOrganizerCount <= 1) {
          throw new ConflictError('Cannot deactivate the last active organizer');
        }
      }

      return tx.user.update({
        where: { id: targetUserId },
        data: { isActive: false },
        select: SAFE_USER_SELECT,
      });
    });
  }

  return {
    createStaffUser,
    listUsers,
    deactivateUser,
  };
}
