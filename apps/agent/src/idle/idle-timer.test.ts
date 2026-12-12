import { describe, expect, it } from 'vitest';
import { IdleTimer } from './idle-timer.js';

const MIN = 60_000;

function timer() {
  return new IdleTimer({ timeoutMinutes: 30, warnBeforeMinutes: 5 });
}

describe('IdleTimer', () => {
  it('rejects a warning window that is not shorter than the timeout', () => {
    expect(() => new IdleTimer({ timeoutMinutes: 5, warnBeforeMinutes: 5 })).toThrow();
  });

  it('starts counting on the first empty observation and stops after the timeout', () => {
    const t = timer();
    expect(t.observe(0, 0)).toEqual({ type: 'none' });
    expect(t.observe(0, 10 * MIN)).toEqual({ type: 'none' });
    expect(t.observe(0, 30 * MIN)).toEqual({ type: 'stop', idleMinutes: 30 });
  });

  it('warns once before stopping', () => {
    const t = timer();
    t.observe(0, 0);
    expect(t.observe(0, 26 * MIN)).toEqual({ type: 'warn', minutesLeft: 4 });
    expect(t.observe(0, 27 * MIN)).toEqual({ type: 'none' });
  });

  it('resets when a player joins', () => {
    const t = timer();
    t.observe(0, 0);
    t.observe(0, 26 * MIN);
    expect(t.observe(2, 27 * MIN)).toEqual({ type: 'none' });
    // Fresh timer: empty again from minute 28, so no stop at minute 31
    expect(t.observe(0, 28 * MIN)).toEqual({ type: 'none' });
    expect(t.observe(0, 31 * MIN)).toEqual({ type: 'none' });
    expect(t.observe(0, 58 * MIN)).toEqual({ type: 'stop', idleMinutes: 30 });
  });

  it('never starts or advances to a stop on unknown player counts', () => {
    const t = timer();
    expect(t.observe(null, 0)).toEqual({ type: 'none' });
    expect(t.observe(null, 60 * MIN)).toEqual({ type: 'none' });
    t.observe(0, 61 * MIN);
    expect(t.observe(null, 200 * MIN)).toEqual({ type: 'none' });
  });

  it('can be reset explicitly (e.g. after a server restart)', () => {
    const t = timer();
    t.observe(0, 0);
    t.reset();
    expect(t.observe(0, 40 * MIN)).toEqual({ type: 'none' });
  });
});
