import { PrismaClient } from '@prisma/client';

const IMMUTABLE_HISTORY_ERROR =
  'RegistrationHistory records are immutable and cannot be modified or deleted.';

export function createPrismaClient(datasourceUrl?: string) {
  const base = new PrismaClient(
    datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : undefined
  );

  return base.$extends({
    query: {
      registrationHistory: {
        async update() {
          throw new Error(IMMUTABLE_HISTORY_ERROR);
        },
        async updateMany() {
          throw new Error(IMMUTABLE_HISTORY_ERROR);
        },
        async upsert() {
          throw new Error(IMMUTABLE_HISTORY_ERROR);
        },
        async delete() {
          throw new Error(IMMUTABLE_HISTORY_ERROR);
        },
        async deleteMany() {
          throw new Error(IMMUTABLE_HISTORY_ERROR);
        },
      },
    },
  });
}

export type AppPrismaClient = ReturnType<typeof createPrismaClient>;

let prismaInstance: AppPrismaClient | null = null;

export function getPrisma(): AppPrismaClient {
  if (!prismaInstance) {
    prismaInstance = createPrismaClient();
  }
  return prismaInstance;
}
