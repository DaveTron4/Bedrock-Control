import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, ServerConfigSchema, parseServerConfig } from './schema.js';
import { EulaNotAcceptedError, MANAGEABLE_KEYS, renderItzgEnv } from './render.js';

describe('ServerConfigSchema', () => {
  it('accepts the default config', () => {
    expect(ServerConfigSchema.safeParse(DEFAULT_CONFIG).success).toBe(true);
  });

  it.each(['latest', '1.21', '1.21.4', '1.8.9'])('accepts version %s', (version) => {
    expect(() => parseServerConfig({ ...DEFAULT_CONFIG, version })).not.toThrow();
  });

  it.each(['', '1', 'v1.21', '1.21.4; rm -rf /', 'snapshot'])('rejects version %j', (version) => {
    expect(() => parseServerConfig({ ...DEFAULT_CONFIG, version })).toThrow();
  });

  it('rejects out-of-range values', () => {
    expect(() => parseServerConfig({ ...DEFAULT_CONFIG, maxPlayers: 0 })).toThrow();
    expect(() => parseServerConfig({ ...DEFAULT_CONFIG, idleTimeoutMinutes: 2 })).toThrow();
    expect(() => parseServerConfig({ ...DEFAULT_CONFIG, memoryGb: 128 })).toThrow();
  });

  it('rejects unknown loaders', () => {
    expect(() => parseServerConfig({ ...DEFAULT_CONFIG, loader: 'bukkit' })).toThrow();
  });
});

describe('renderItzgEnv', () => {
  it('refuses to render until the EULA is accepted', () => {
    expect(() => renderItzgEnv(DEFAULT_CONFIG, { eulaAccepted: false })).toThrow(
      EulaNotAcceptedError,
    );
  });

  it('renders the default config', () => {
    expect(renderItzgEnv(DEFAULT_CONFIG, { eulaAccepted: true })).toEqual({
      EULA: 'TRUE',
      VERSION: 'LATEST',
      TYPE: 'VANILLA',
      MOTD: 'A Minecraft server',
      MAX_PLAYERS: '10',
      DIFFICULTY: 'normal',
      MODE: 'survival',
      PVP: 'true',
      MEMORY: '2G',
      ENABLE_WHITELIST: 'true',
      ENFORCE_WHITELIST: 'true',
    });
  });

  it('maps loaders and explicit versions', () => {
    const env = renderItzgEnv(
      { ...DEFAULT_CONFIG, loader: 'neoforge', version: '1.21.1', memoryGb: 6 },
      { eulaAccepted: true },
    );
    expect(env).toMatchObject({ TYPE: 'NEOFORGE', VERSION: '1.21.1', MEMORY: '6G' });
  });

  it('omits unmanaged keys so manual edits survive', () => {
    const env = renderItzgEnv(
      { ...DEFAULT_CONFIG, unmanaged: ['motd', 'maxPlayers'] },
      { eulaAccepted: true },
    );
    expect(env).not.toHaveProperty('MOTD');
    expect(env).not.toHaveProperty('MAX_PLAYERS');
    expect(env).toHaveProperty('DIFFICULTY', 'normal');
  });

  it('synchronizes the whitelist and ops lists when they are set', () => {
    const env = renderItzgEnv(
      { ...DEFAULT_CONFIG, whitelist: ['Alex', 'Steve_2'], ops: ['Alex'] },
      { eulaAccepted: true },
    );
    expect(env).toMatchObject({
      WHITELIST: 'Alex,Steve_2',
      EXISTING_WHITELIST_FILE: 'SYNCHRONIZE',
      OPS: 'Alex',
      EXISTING_OPS_FILE: 'SYNCHRONIZE',
    });
  });

  it('rejects invalid Minecraft usernames', () => {
    expect(() => parseServerConfig({ ...DEFAULT_CONFIG, whitelist: ['ab'] })).toThrow();
    expect(() => parseServerConfig({ ...DEFAULT_CONFIG, whitelist: ['has space'] })).toThrow();
    expect(() => parseServerConfig({ ...DEFAULT_CONFIG, ops: ['x'.repeat(17)] })).toThrow();
  });

  it('never exposes non-renderable keys as manageable', () => {
    expect(MANAGEABLE_KEYS).not.toContain('edition');
    expect(MANAGEABLE_KEYS).not.toContain('unmanaged');
    expect(MANAGEABLE_KEYS).toContain('motd');
  });
});
