import bcrypt from 'bcryptjs';
import { UserRole } from '@prisma/client';
import dotenv from 'dotenv';
import { getPrisma, type AppPrismaClient } from '../src/lib/prisma.js';
import { normalizeEmail } from '../src/utils/email.js';

dotenv.config();

export interface SeedOrganizerOptions {
  name?: string;
  email?: string;
  password?: string;
  nodeEnv?: string;
}

export async function seedInitialOrganizer(
  prisma: AppPrismaClient = getPrisma(),
  options: SeedOrganizerOptions = {}
) {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const rawEmail = options.email ?? process.env.SEED_ORGANIZER_EMAIL;
  const rawPassword = options.password ?? process.env.SEED_ORGANIZER_PASSWORD;
  const name = (options.name ?? process.env.SEED_ORGANIZER_NAME ?? 'Conference Organizer').trim();

  if (nodeEnv === 'production' && (!rawEmail || !rawPassword)) {
    throw new Error(
      'SEED_ORGANIZER_EMAIL and SEED_ORGANIZER_PASSWORD must be provided in production.'
    );
  }

  const email = normalizeEmail(rawEmail ?? 'organizer@conference.local');
  const password = rawPassword ?? 'ChangeMe123!';

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true, email: true, name: true, role: true, isActive: true },
  });

  if (existing) {
    return { created: false, user: existing };
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({
    data: {
      email,
      name,
      passwordHash,
      role: UserRole.ORGANIZER,
      isActive: true,
    },
    select: { id: true, email: true, name: true, role: true, isActive: true },
  });

  return { created: true, user };
}

const isDirectExecution =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  process.argv[1].endsWith('seed.ts');

if (isDirectExecution) {
  const prisma = getPrisma();
  seedInitialOrganizer(prisma)
    .then((result) => {
      console.log(
        result.created
          ? `Seeded initial organizer: ${result.user.email}`
          : `Initial organizer already exists: ${result.user.email}`
      );
    })
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
