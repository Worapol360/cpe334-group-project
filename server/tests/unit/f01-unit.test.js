import { describe, expect, it } from 'vitest';
import { checkRole } from '../../src/domain/roles.js';
import { isSessionExpired, validateSessionConfig } from '../../src/domain/auth.js';
import { config } from '../../src/config.js';

describe('TC-F01-10 unit part: requireRole domain check', () => {
  it('TC-F01-10: rejects a respondent session for an owner-only route', () => {
    expect(checkRole({ id: 1, displayName: 'Respondent One', role: 'respondent' }, 'owner')).toBe(
      false,
    );
  });

  it('TC-F01-10: accepts an owner session for an owner-only route', () => {
    expect(checkRole({ id: 2, displayName: 'Owner One', role: 'owner' }, 'owner')).toBe(true);
  });
});

describe('CHG-03 TC-F01-20: session policy configuration defaults', () => {
  it('TC-F01-20: config exposes default sessionIdleMinutes=30 and sessionAbsoluteMinutes=480', () => {
    expect(config.sessionIdleMinutes).toBe(30);
    expect(config.sessionAbsoluteMinutes).toBe(480);
  });
});

describe('CHG-03 TC-F01-21: startup configuration validation', () => {
  it('TC-F01-21: validateSessionConfig accepts valid configuration', () => {
    expect(typeof validateSessionConfig).toBe('function');
    expect(() => validateSessionConfig({ sessionIdleMinutes: 30, sessionAbsoluteMinutes: 480 })).not.toThrow();
  });

  it('TC-F01-21: validateSessionConfig rejects non-positive idle or absolute minutes', () => {
    expect(typeof validateSessionConfig).toBe('function');
    expect(() => validateSessionConfig({ sessionIdleMinutes: 0, sessionAbsoluteMinutes: 480 })).toThrow(/SESSION_IDLE_MINUTES/);
    expect(() => validateSessionConfig({ sessionIdleMinutes: -5, sessionAbsoluteMinutes: 480 })).toThrow(/SESSION_IDLE_MINUTES/);
    expect(() => validateSessionConfig({ sessionIdleMinutes: 30, sessionAbsoluteMinutes: 0 })).toThrow(/SESSION_ABSOLUTE_MINUTES/);
    expect(() => validateSessionConfig({ sessionIdleMinutes: 30, sessionAbsoluteMinutes: -10 })).toThrow(/SESSION_ABSOLUTE_MINUTES/);
  });

  it('TC-F01-21: validateSessionConfig rejects when idle exceeds absolute', () => {
    expect(typeof validateSessionConfig).toBe('function');
    expect(() => validateSessionConfig({ sessionIdleMinutes: 500, sessionAbsoluteMinutes: 480 })).toThrow(/greater than/i);
  });
});

describe('CHG-03 TC-F01-16..19: session policy boundaries and renewal (B1..B6)', () => {
  const baseCreatedAt = new Date('2026-11-29T10:00:00.000Z');
  const idleMinutes = 30;
  const absoluteMinutes = 480;

  it('TC-F01-16 (B1): session at idle 29:59 is valid (not expired)', () => {
    const session = {
      createdAt: baseCreatedAt,
      lastActivityAt: new Date('2026-11-29T10:00:00.000Z'),
      revokedAt: null,
    };
    const now = new Date('2026-11-29T10:29:59.000Z');
    expect(isSessionExpired(session, { now, idleMinutes, absoluteMinutes })).toBe(false);
  });

  it('TC-F01-17 (B2): session at idle 30:00 is expired', () => {
    const session = {
      createdAt: baseCreatedAt,
      lastActivityAt: new Date('2026-11-29T10:00:00.000Z'),
      revokedAt: null,
    };
    const now = new Date('2026-11-29T10:30:00.000Z');
    expect(isSessionExpired(session, { now, idleMinutes, absoluteMinutes })).toBe(true);
  });

  it('TC-F01-18 (B3): session at absolute 7:59:59 with recent activity is valid', () => {
    const session = {
      createdAt: baseCreatedAt,
      lastActivityAt: new Date('2026-11-29T17:50:00.000Z'),
      revokedAt: null,
    };
    const now = new Date('2026-11-29T17:59:59.000Z');
    expect(isSessionExpired(session, { now, idleMinutes, absoluteMinutes })).toBe(false);
  });

  it('TC-F01-19 (B4): session at absolute 8:00:00 is expired even with recent activity', () => {
    const session = {
      createdAt: baseCreatedAt,
      lastActivityAt: new Date('2026-11-29T17:59:30.000Z'),
      revokedAt: null,
    };
    const now = new Date('2026-11-29T18:00:00.000Z');
    expect(isSessionExpired(session, { now, idleMinutes, absoluteMinutes })).toBe(true);
  });

  it('TC-F01-16 (B5): sliding renewal sequence extends lifetime past 30m', () => {
    const session = {
      createdAt: baseCreatedAt,
      lastActivityAt: new Date('2026-11-29T10:29:59.000Z'),
      revokedAt: null,
    };
    const now = new Date('2026-11-29T10:59:58.000Z');
    expect(isSessionExpired(session, { now, idleMinutes, absoluteMinutes })).toBe(false);
  });

  it('TC-F01-19 (B6): absolute maximum overrides active usage', () => {
    const session = {
      createdAt: baseCreatedAt,
      lastActivityAt: new Date('2026-11-29T18:05:00.000Z'),
      revokedAt: null,
    };
    const now = new Date('2026-11-29T18:05:10.000Z');
    expect(isSessionExpired(session, { now, idleMinutes, absoluteMinutes })).toBe(true);
  });

  it('TC-F01-08: revoked session is expired regardless of time', () => {
    const session = {
      createdAt: baseCreatedAt,
      lastActivityAt: new Date('2026-11-29T10:05:00.000Z'),
      revokedAt: new Date('2026-11-29T10:06:00.000Z'),
    };
    const now = new Date('2026-11-29T10:07:00.000Z');
    expect(isSessionExpired(session, { now, idleMinutes, absoluteMinutes })).toBe(true);
  });
});
