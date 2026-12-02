import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { createPrismaClient, type AppPrismaClient } from '../../src/lib/prisma.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

const TEST_DB_NAME = 'conference_db_test';

function assertSafeSchemaName(schemaName: string) {
  if (!/^[a-z][a-z0-9_]*$/.test(schemaName)) {
    throw new Error(`Invalid test schema name: ${schemaName}`);
  }
}

function buildUrlWithDatabase(baseUrl: string, databaseName: string, schema?: string): string {
  const parsed = new URL(baseUrl);
  parsed.pathname = `/${databaseName}`;
  if (schema) {
    parsed.searchParams.set('schema', schema);
  } else {
    parsed.searchParams.delete('schema');
  }
  return parsed.toString();
}

export function getTestDatabaseUrl(schemaName: string): string {
  assertSafeSchemaName(schemaName);

  const rawBase = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!rawBase) {
    throw new Error('DATABASE_URL or TEST_DATABASE_URL must be configured to run DB tests');
  }

  const targetUrl = process.env.TEST_DATABASE_URL
    ? (() => {
        const u = new URL(rawBase);
        u.searchParams.set('schema', schemaName);
        return u.toString();
      })()
    : buildUrlWithDatabase(rawBase, TEST_DB_NAME, schemaName);

  const dbName = new URL(targetUrl).pathname.replace(/^\//, '');
  if (dbName === 'conference_db' || !dbName.endsWith('_test')) {
    throw new Error(
      `Refusing to run destructive test setup against non-test database "${dbName}"`
    );
  }

  return targetUrl;
}

async function ensureTestDatabaseExists(testDatabaseUrl: string): Promise<void> {
  const testDbName = new URL(testDatabaseUrl).pathname.replace(/^\//, '');
  const maintenanceUrl = buildUrlWithDatabase(testDatabaseUrl, 'postgres');

  const adminClient = new PrismaClient({
    datasources: { db: { url: maintenanceUrl } },
  });

  try {
    const existing = await adminClient.$queryRawUnsafe<Array<{ datname: string }>>(
      'SELECT datname FROM pg_database WHERE datname = $1',
      testDbName
    );
    if (existing.length === 0) {
      try {
        await adminClient.$executeRawUnsafe(`CREATE DATABASE "${testDbName}"`);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const code = (err as { meta?: { code?: string } })?.meta?.code;
        if (code !== '42P04' && !message.includes('42P04') && !message.includes('already exists')) {
          throw err;
        }
      }
    }
  } finally {
    await adminClient.$disconnect();
  }
}

export async function prepareIsolatedTestSchema(schemaName: string): Promise<{
  databaseUrl: string;
  databaseName: string;
  prisma: AppPrismaClient;
}> {
  const databaseUrl = getTestDatabaseUrl(schemaName);
  const databaseName = new URL(databaseUrl).pathname.replace(/^\//, '');

  await ensureTestDatabaseExists(databaseUrl);

  const publicUrl = buildUrlWithDatabase(databaseUrl, databaseName, 'public');
  const schemaAdmin = new PrismaClient({
    datasources: { db: { url: publicUrl } },
  });

  try {
    await schemaAdmin.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
    await schemaAdmin.$executeRawUnsafe(`CREATE SCHEMA "${schemaName}"`);
  } finally {
    await schemaAdmin.$disconnect();
  }

  const prismaBin = path.resolve(SERVER_ROOT, 'node_modules/prisma/build/index.js');
  execFileSync(process.execPath, [prismaBin, 'migrate', 'deploy'], {
    cwd: SERVER_ROOT,
    env: {
      ...process.env,
      DATABASE_URL: databaseUrl,
    },
    stdio: 'pipe',
  });

  return {
    databaseUrl,
    databaseName,
    prisma: createPrismaClient(databaseUrl),
  };
}
