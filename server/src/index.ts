import { getEnv } from './config/env.js';
import { createApp } from './app.js';
import { getPrisma } from './lib/prisma.js';
import { startExpiryCron } from './jobs/expiryCron.js';

const env = getEnv();
const prisma = getPrisma();
const app = createApp({ env, prisma });

const expiryTask = startExpiryCron(prisma, env.EXPIRY_CRON_SCHEDULE);

const server = app.listen(env.PORT, '0.0.0.0', () => {
  console.log(`Server listening on http://0.0.0.0:${env.PORT} (${env.NODE_ENV})`);
});

process.on('SIGTERM', () => {
  expiryTask.stop();
  server.close(async () => {
    await prisma.$disconnect();
  });
});
