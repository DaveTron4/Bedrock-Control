import { describe, expect, it } from 'vitest';
import { describeOutcome, timeAgo, yesNo } from './format.js';

describe('format helpers', () => {
  it('describes config outcomes', () => {
    expect(describeOutcome('saved')).toMatch(/offline/);
    expect(describeOutcome('applied')).toMatch(/next time/);
    expect(describeOutcome('restart_required')).toMatch(/restart/);
  });

  it('formats booleans and ages', () => {
    expect(yesNo(true)).toBe('✅');
    expect(yesNo(false)).toBe('❌');
    const now = new Date('2026-01-02T00:00:00Z');
    const ago = (ms: number) => timeAgo(new Date(now.getTime() - ms), now);
    expect(ago(10_000)).toBe('just now');
    expect(ago(60_000)).toBe('1 minute ago');
    expect(ago(5 * 60_000)).toBe('5 minutes ago');
    expect(ago(60 * 60_000)).toBe('1 hour ago');
    expect(ago(3 * 60 * 60_000)).toBe('3 hours ago');
    expect(ago(5 * 24 * 60 * 60_000)).toBe('5 days ago');
    expect(timeAgo(new Date(now.getTime() + 5000), now)).toBe('just now');
  });
});
