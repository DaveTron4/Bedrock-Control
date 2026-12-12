import { describe, expect, it } from 'vitest';
import { parseListResponse } from './list.js';

describe('parseListResponse', () => {
  it('parses players from modern vanilla output', () => {
    expect(parseListResponse('There are 2 of a max of 20 players online: Alice, Bob')).toEqual({
      online: 2,
      max: 20,
      names: ['Alice', 'Bob'],
    });
  });

  it('parses an empty server', () => {
    expect(parseListResponse('There are 0 of a max of 20 players online:')).toEqual({
      online: 0,
      max: 20,
      names: [],
    });
  });

  it('parses the older "max 20" wording', () => {
    expect(parseListResponse('There are 1 of a max 20 players online: Steve')).toEqual({
      online: 1,
      max: 20,
      names: ['Steve'],
    });
  });

  it('ignores colour codes', () => {
    expect(
      parseListResponse('§6There are §c3§6 of a max of §c10§6 players online: A, B, C'),
    ).toEqual({ online: 3, max: 10, names: ['A', 'B', 'C'] });
  });

  it('returns null for unrecognized output instead of guessing 0 players', () => {
    expect(parseListResponse('Unknown command')).toBeNull();
    expect(parseListResponse('')).toBeNull();
  });
});
