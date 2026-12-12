import { describe, expect, it } from 'vitest';
import { generatePairingCode, generateToken, normalizePairingCode, sha256 } from './secrets.js';

describe('secrets', () => {
  it('hashes deterministically', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('generates unambiguous pairing codes', () => {
    for (let i = 0; i < 50; i++) {
      expect(generatePairingCode()).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
    }
  });

  it('generates distinct long tokens', () => {
    const a = generateToken();
    expect(a).toHaveLength(43);
    expect(a).not.toBe(generateToken());
  });

  it.each([
    ['k7qm3xwp', 'K7QM-3XWP'],
    [' K7QM-3XWP ', 'K7QM-3XWP'],
    ['k7qm 3xwp', 'K7QM-3XWP'],
    ['short', 'SHORT'],
  ])('normalizes %j to %j', (input, expected) => {
    expect(normalizePairingCode(input)).toBe(expected);
  });
});
