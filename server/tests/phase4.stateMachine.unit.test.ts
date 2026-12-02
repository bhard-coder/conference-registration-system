import { ActorType, RegistrationStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { assertValidTransition } from '../src/domain/registrationStateMachine.js';

describe('Phase 4 Unit — Registration State Machine', () => {
  it('allows all approved transitions', () => {
    expect(() =>
      assertValidTransition(
        RegistrationStatus.RESERVED,
        RegistrationStatus.CONFIRMED,
        ActorType.USER
      )
    ).not.toThrow();

    expect(() =>
      assertValidTransition(
        RegistrationStatus.RESERVED,
        RegistrationStatus.CANCELLED,
        ActorType.USER
      )
    ).not.toThrow();

    expect(() =>
      assertValidTransition(
        RegistrationStatus.RESERVED,
        RegistrationStatus.EXPIRED,
        ActorType.SYSTEM
      )
    ).not.toThrow();

    expect(() =>
      assertValidTransition(
        RegistrationStatus.CONFIRMED,
        RegistrationStatus.CHECKED_IN,
        ActorType.USER
      )
    ).not.toThrow();

    expect(() =>
      assertValidTransition(
        RegistrationStatus.CONFIRMED,
        RegistrationStatus.CANCELLED,
        ActorType.USER
      )
    ).not.toThrow();
  });

  it('rejects all illegal transitions with ConflictError (409) and clear messages', () => {
    expect(() =>
      assertValidTransition(
        RegistrationStatus.RESERVED,
        RegistrationStatus.CHECKED_IN,
        ActorType.USER
      )
    ).toThrow(/confirmed first/i);

    expect(() =>
      assertValidTransition(
        RegistrationStatus.CHECKED_IN,
        RegistrationStatus.CANCELLED,
        ActorType.USER
      )
    ).toThrow(/already CHECKED_IN/i);

    expect(() =>
      assertValidTransition(
        RegistrationStatus.RESERVED,
        RegistrationStatus.EXPIRED,
        ActorType.USER
      )
    ).toThrow(/system expiry/i);

    expect(() =>
      assertValidTransition(
        RegistrationStatus.CANCELLED,
        RegistrationStatus.CONFIRMED,
        ActorType.USER
      )
    ).toThrow(/terminal status/i);

    expect(() =>
      assertValidTransition(
        RegistrationStatus.EXPIRED,
        RegistrationStatus.RESERVED,
        ActorType.USER
      )
    ).toThrow(/terminal status/i);

    expect(() =>
      assertValidTransition(
        RegistrationStatus.CONFIRMED,
        RegistrationStatus.CONFIRMED,
        ActorType.USER
      )
    ).toThrow(/already in status/i);
  });
});
