import { describe, expect, it } from 'vitest';
import { hasLevel, resolveLevel, type RoleLevels } from './permissions.js';

const roles: RoleLevels = new Map([
  ['mods', 'operator'],
  ['owners', 'admin'],
]);

describe('resolveLevel', () => {
  it('defaults to player', () => {
    expect(resolveLevel({ roleIds: [], hasManageGuild: false }, roles)).toBe('player');
    expect(resolveLevel({ roleIds: ['unmapped'], hasManageGuild: false }, roles)).toBe('player');
  });

  it('uses the highest mapped role', () => {
    expect(resolveLevel({ roleIds: ['mods'], hasManageGuild: false }, roles)).toBe('operator');
    expect(resolveLevel({ roleIds: ['mods', 'owners'], hasManageGuild: false }, roles)).toBe(
      'admin',
    );
    expect(resolveLevel({ roleIds: ['owners', 'mods'], hasManageGuild: false }, roles)).toBe(
      'admin',
    );
  });

  it('always treats Manage Server as admin', () => {
    expect(resolveLevel({ roleIds: [], hasManageGuild: true }, new Map())).toBe('admin');
  });
});

describe('hasLevel', () => {
  it('compares levels by rank', () => {
    expect(hasLevel('admin', 'operator')).toBe(true);
    expect(hasLevel('operator', 'operator')).toBe(true);
    expect(hasLevel('player', 'operator')).toBe(false);
  });
});
