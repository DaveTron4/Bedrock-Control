import { describe, expect, it } from 'vitest';
import { DISCORD_FIELD_LIMIT, findBlockedCommand, truncate } from './blocklist.js';

describe('findBlockedCommand', () => {
  it.each([
    ['stop', 'stop'],
    ['STOP', 'stop'],
    ['/stop', 'stop'],
    ['/minecraft:stop', 'stop'],
    ['op Steve', 'op'],
    ['execute as @a run op Steve', 'op'],
    ['execute run execute run minecraft:deop Alex', 'deop'],
  ])('blocks %j', (cmd, blocked) => {
    expect(findBlockedCommand(cmd)).toBe(blocked);
  });

  it.each(['stopsound @a', 'say stop now', 'whitelist add Bob', 'list', 'opinion', ''])(
    'allows %j',
    (cmd) => {
      expect(findBlockedCommand(cmd)).toBeUndefined();
    },
  );
});

describe('truncate', () => {
  it('leaves short text alone', () => {
    expect(truncate('hello', DISCORD_FIELD_LIMIT)).toBe('hello');
  });

  it('cuts long text to exactly the limit with a marker', () => {
    const result = truncate('x'.repeat(5000), DISCORD_FIELD_LIMIT);
    expect(result).toHaveLength(DISCORD_FIELD_LIMIT);
    expect(result.endsWith('…(truncated)')).toBe(true);
  });

  it('rejects a limit smaller than the marker', () => {
    expect(() => truncate('abc', 5)).toThrow();
  });
});
