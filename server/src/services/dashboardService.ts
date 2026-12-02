import {
  CapacityAlertState,
  RegistrationStatus,
  UserRole,
} from '@prisma/client';
import { getEnv } from '../config/env.js';
import { toLocalCalendarDate } from '../domain/dateValidation.js';
import { getPrisma, type AppPrismaClient } from '../lib/prisma.js';
import type { SafeUser } from '../types/auth.js';

function getZonedDateParts(instant: Date, timezone: string) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const map: Record<string, string> = {};
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

/**
 * Resolves YYYY-MM-DD 00:00:00.000 in `timezone` to its UTC instant.
 */
function zonedMidnightToUtc(dateStr: string, timezone: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0, 0);
  let guess = targetUtcMs;

  for (let i = 0; i < 4; i += 1) {
    const p = getZonedDateParts(new Date(guess), timezone);
    const zonedAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
    const diff = targetUtcMs - zonedAsUtcMs;
    if (diff === 0) break;
    guess += diff;
  }

  return new Date(guess);
}

function addCalendarDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function getIsoWeekdayMondayOffset(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dayOfWeek = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  return (dayOfWeek + 6) % 7; // Mon=0..Sun=6
}

export function createDashboardService(
  prisma: AppPrismaClient = getPrisma(),
  appTimezone: string = getEnv().APP_TIMEZONE
) {
  async function getDashboard(viewer: SafeUser, now: Date = new Date()) {
    const isStaff = viewer.role === UserRole.STAFF;

    const todayStr = toLocalCalendarDate(now, appTimezone);
    const tomorrowStr = addCalendarDays(todayStr, 1);
    const todayStartUtc = zonedMidnightToUtc(todayStr, appTimezone);
    const tomorrowStartUtc = zonedMidnightToUtc(tomorrowStr, appTimezone);

    const mondayOffset = getIsoWeekdayMondayOffset(todayStr);
    const weekStartStr = addCalendarDays(todayStr, -mondayOffset);
    const weekStartUtc = zonedMidnightToUtc(weekStartStr, appTimezone);

    const fourteenStartStr = addCalendarDays(todayStr, -13);
    const fourteenStartUtc = zonedMidnightToUtc(fourteenStartStr, appTimezone);

    const sessionWhere = {
      event: { isArchived: false },
      ...(isStaff ? { staffAssignments: { some: { userId: viewer.id } } } : {}),
    };

    const sessions = await prisma.session.findMany({
      where: sessionWhere,
      include: {
        event: { select: { id: true, name: true, timezone: true } },
        capacityAlert: { select: { state: true } },
      },
      orderBy: { startTime: 'asc' },
    });

    const sessionIds = sessions.map((s) => s.id);

    const [
      sessionsToday,
      checkedInToday,
      expiredThisWeek,
      activeAlertCount,
      groupedBySessionStatus,
      recentCheckIns,
    ] = await Promise.all([
      prisma.session.count({
        where: {
          ...sessionWhere,
          startTime: { gte: todayStartUtc, lt: tomorrowStartUtc },
        },
      }),
      sessionIds.length > 0
        ? prisma.registration.count({
            where: {
              sessionId: { in: sessionIds },
              checkedInAt: { gte: todayStartUtc, lt: tomorrowStartUtc },
            },
          })
        : Promise.resolve(0),
      sessionIds.length > 0
        ? prisma.registration.count({
            where: {
              sessionId: { in: sessionIds },
              expiredAt: { gte: weekStartUtc, lte: now },
            },
          })
        : Promise.resolve(0),
      sessionIds.length > 0
        ? prisma.sessionCapacityAlert.count({
            where: {
              sessionId: { in: sessionIds },
              state: CapacityAlertState.ACTIVE,
            },
          })
        : Promise.resolve(0),
      sessionIds.length > 0
        ? prisma.registration.groupBy({
            by: ['sessionId', 'status'],
            where: { sessionId: { in: sessionIds } },
            _count: { _all: true },
          })
        : Promise.resolve([]),
      sessionIds.length > 0
        ? prisma.registration.findMany({
            where: {
              sessionId: { in: sessionIds },
              checkedInAt: { gte: fourteenStartUtc, lt: tomorrowStartUtc },
            },
            select: { checkedInAt: true },
          })
        : Promise.resolve([]),
    ]);

    const byStatus: Record<RegistrationStatus, number> = {
      RESERVED: 0,
      CONFIRMED: 0,
      CHECKED_IN: 0,
      CANCELLED: 0,
      EXPIRED: 0,
    };

    const perSessionCounts = new Map<
      string,
      Record<RegistrationStatus, number>
    >();

    for (const row of groupedBySessionStatus) {
      const count = row._count._all;
      byStatus[row.status] += count;
      let bucket = perSessionCounts.get(row.sessionId);
      if (!bucket) {
        bucket = {
          RESERVED: 0,
          CONFIRMED: 0,
          CHECKED_IN: 0,
          CANCELLED: 0,
          EXPIRED: 0,
        };
        perSessionCounts.set(row.sessionId, bucket);
      }
      bucket[row.status] += count;
    }

    let sessionsAtCapacity = 0;
    const bySession = sessions.map((s) => {
      const counts = perSessionCounts.get(s.id) ?? {
        RESERVED: 0,
        CONFIRMED: 0,
        CHECKED_IN: 0,
        CANCELLED: 0,
        EXPIRED: 0,
      };
      const occupied = counts.RESERVED + counts.CONFIRMED + counts.CHECKED_IN;
      if (occupied >= s.capacity) {
        sessionsAtCapacity += 1;
      }
      return {
        sessionId: s.id,
        title: s.title,
        eventId: s.event.id,
        eventName: s.event.name,
        capacity: s.capacity,
        reserved: counts.RESERVED,
        confirmed: counts.CONFIRMED,
        checkedIn: counts.CHECKED_IN,
        cancelled: counts.CANCELLED,
        expired: counts.EXPIRED,
        occupied,
        remaining: Math.max(0, s.capacity - occupied),
      };
    });

    const dailyMap = new Map<string, number>();
    for (let i = 0; i < 14; i += 1) {
      dailyMap.set(addCalendarDays(fourteenStartStr, i), 0);
    }
    for (const r of recentCheckIns) {
      if (r.checkedInAt) {
        const key = toLocalCalendarDate(r.checkedInAt, appTimezone);
        if (dailyMap.has(key)) {
          dailyMap.set(key, (dailyMap.get(key) ?? 0) + 1);
        }
      }
    }

    const checkInsLast14Days = Array.from(dailyMap.entries()).map(
      ([date, count]) => ({ date, count })
    );

    return {
      timezone: appTimezone,
      kpis: {
        sessionsToday,
        checkedInToday,
        expiredThisWeek,
        sessionsAtCapacity,
      },
      activeAlertCount,
      byStatus,
      bySession,
      checkInsLast14Days,
    };
  }

  return {
    getDashboard,
  };
}
