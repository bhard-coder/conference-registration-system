import cron from 'node-cron';
import type { AppPrismaClient } from '../lib/prisma.js';
import { expireStaleReservations } from '../services/expiryService.js';

export function startExpiryCron(prisma: AppPrismaClient, schedule: string) {
  let running = false;

  const runSweep = async () => {
    if (running) return;
    running = true;
    try {
      const result = await expireStaleReservations(prisma);
      if (result.expiredCount > 0) {
        console.log(
          `[expiryCron] Expired ${result.expiredCount} stale reservation(s) across ${result.affectedSessionIds.length} session(s)`
        );
      }
    } catch (error) {
      console.error('[expiryCron] Error expiring stale reservations:', error);
    } finally {
      running = false;
    }
  };

  void runSweep();

  const task = cron.schedule(schedule, () => {
    void runSweep();
  });

  return task;
}
