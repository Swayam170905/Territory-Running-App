import { describe, expect, it, vi } from 'vitest';
import { createLogger, LOG_LEVELS } from './logger.js';
import { clearSession, getSession, isValidSession, setSession, subscribe, SESSION_END_REASON } from './sessionStore.js';

describe('logger', () => {
  it('LOG-01 forwards to the sink with a scope prefix only when enabled', () => {
    const sink = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const on = createLogger('auth', { enabled: true, sink });
    for (const level of LOG_LEVELS) on[level]('message', 1);
    for (const level of LOG_LEVELS) expect(sink[level]).toHaveBeenCalledWith('[auth]', 'message', 1);

    const off = createLogger('auth', { enabled: false, sink });
    off.error('hidden');
    expect(sink.error).toHaveBeenCalledTimes(1);
  });
});

describe('session store', () => {
  it('SESS-01 holds one frozen session in memory and notifies subscribers with the end reason', () => {
    const events = [];
    const unsubscribe = subscribe((session, reason) => events.push([session?.user.id ?? null, reason]));
    expect(setSession({ accessToken: 'a', user: { id: 'u1' } })).toBe(true);
    expect(Object.isFrozen(getSession())).toBe(true);
    expect(setSession({ user: { id: 'u2' } })).toBe(false);
    clearSession(SESSION_END_REASON.UNAUTHORIZED);
    clearSession(); // already signed out: no second event
    unsubscribe();
    expect(events).toEqual([['u1', null], [null, 'unauthorized']]);
    expect(isValidSession(null)).toBe(false);
  });
});
