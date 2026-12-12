import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const TOKEN = 'not-a-real-id.not-a-real-ts.not-a-real-signature';

const base = {
  DISCORD_TOKEN: TOKEN,
  DISCORD_CLIENT_ID: '123456789',
  DATABASE_URL: 'postgres://craftctl:craftctl@postgres:5432/craftctl',
};

describe('loadEnv', () => {
  it('applies defaults', () => {
    expect(loadEnv(base)).toMatchObject({
      PORT: 8080,
      HOST: '0.0.0.0',
      AGENT_CONTROL_PLANE_URL: 'http://control-plane:8080',
      MC_CONNECT_ADDRESS: 'localhost',
    });
    expect(loadEnv(base).DISCORD_DEV_GUILD_ID).toBeUndefined();
  });

  it('accepts a dev guild and treats blank as unset', () => {
    expect(loadEnv({ ...base, DISCORD_DEV_GUILD_ID: '42' }).DISCORD_DEV_GUILD_ID).toBe('42');
    expect(loadEnv({ ...base, DISCORD_DEV_GUILD_ID: ' ' }).DISCORD_DEV_GUILD_ID).toBeUndefined();
  });

  it('explains what is wrong', () => {
    expect(() => loadEnv({ ...base, DISCORD_TOKEN: '' })).toThrow('Reset Token');
    expect(() => loadEnv({ ...base, DISCORD_CLIENT_ID: 'abc' })).toThrow('Application ID');
    expect(() => loadEnv({ ...base, DATABASE_URL: 'mysql://x' })).toThrow('postgres');
    expect(() => loadEnv({ ...base, DISCORD_DEV_GUILD_ID: 'abc' })).toThrow('DISCORD_DEV_GUILD_ID');
  });
});

describe('DISCORD_TOKEN', () => {
  it('strips quotes, whitespace and a Bot prefix', () => {
    for (const raw of [
      ` ${TOKEN} `,
      `"${TOKEN}"`,
      `'${TOKEN}'`,
      `Bot ${TOKEN}`,
      `"Bot ${TOKEN}"`,
    ]) {
      expect(loadEnv({ ...base, DISCORD_TOKEN: raw }).DISCORD_TOKEN).toBe(TOKEN);
    }
  });

  it('rejects a client secret', () => {
    expect(() => loadEnv({ ...base, DISCORD_TOKEN: 'aBcDeFgHiJkLmNoPqRsTuVwXyZ012345' })).toThrow(
      'Client Secret',
    );
  });
});
