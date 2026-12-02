import { ActorType, RegistrationStatus } from '@prisma/client';
import { ConflictError } from '../utils/errors.js';

const USER_TRANSITIONS: Record<RegistrationStatus, readonly RegistrationStatus[]> = {
  [RegistrationStatus.RESERVED]: [
    RegistrationStatus.CONFIRMED,
    RegistrationStatus.CANCELLED,
  ],
  [RegistrationStatus.CONFIRMED]: [
    RegistrationStatus.CHECKED_IN,
    RegistrationStatus.CANCELLED,
  ],
  [RegistrationStatus.CHECKED_IN]: [],
  [RegistrationStatus.CANCELLED]: [],
  [RegistrationStatus.EXPIRED]: [],
};

const SYSTEM_TRANSITIONS: Record<RegistrationStatus, readonly RegistrationStatus[]> = {
  [RegistrationStatus.RESERVED]: [RegistrationStatus.EXPIRED],
  [RegistrationStatus.CONFIRMED]: [],
  [RegistrationStatus.CHECKED_IN]: [],
  [RegistrationStatus.CANCELLED]: [],
  [RegistrationStatus.EXPIRED]: [],
};

export function assertValidTransition(
  fromStatus: RegistrationStatus,
  toStatus: RegistrationStatus,
  actorType: ActorType = ActorType.USER
): void {
  if (fromStatus === toStatus) {
    throw new ConflictError(`Registration is already in status ${fromStatus}`);
  }

  if (
    fromStatus === RegistrationStatus.RESERVED &&
    toStatus === RegistrationStatus.CHECKED_IN
  ) {
    throw new ConflictError(
      'Cannot check in directly from RESERVED: reservation must be confirmed first (RESERVED -> CONFIRMED -> CHECKED_IN)'
    );
  }

  if (
    fromStatus === RegistrationStatus.CHECKED_IN &&
    toStatus === RegistrationStatus.CANCELLED
  ) {
    throw new ConflictError(
      'Cannot cancel a registration that is already CHECKED_IN'
    );
  }

  if (toStatus === RegistrationStatus.EXPIRED && actorType !== ActorType.SYSTEM) {
    throw new ConflictError(
      'Only the system expiry worker can mark a registration as EXPIRED'
    );
  }

  const allowed =
    actorType === ActorType.SYSTEM
      ? SYSTEM_TRANSITIONS[fromStatus]
      : USER_TRANSITIONS[fromStatus];

  if (!allowed.includes(toStatus)) {
    const allowedText = allowed.length > 0 ? allowed.join(', ') : 'none (terminal status)';
    throw new ConflictError(
      `Invalid status transition from ${fromStatus} to ${toStatus}; allowed transitions from ${fromStatus}: ${allowedText}`
    );
  }
}
