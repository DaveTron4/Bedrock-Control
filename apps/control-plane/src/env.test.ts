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
    expect(loadEnv(base)).toMatchObject({
      AGENT_IMAGE: 'ghcr.io/davetron4/craftctl-agent:stable',
      TRUST_PROXY: 'none',
      DISCORD_CLEAR_GUILD_COMMANDS: [],
    });
  });

  it('parses the proxy setting and the guilds to clean up', () => {
    const env = loadEnv({
      ...base,
      TRUST_PROXY: 'cloudflare',
      DISCORD_CLEAR_GUILD_COMMANDS: ' 111, 222 ,,',
      AGENT_IMAGE: 'ghcr.io/me/agent:edge',
    });
    expect(env.TRUST_PROXY).toBe('cloudflare');
    expect(env.DISCORD_CLEAR_GUILD_COMMANDS).toEqual(['111', '222']);
    expect(env.AGENT_IMAGE).toBe('ghcr.io/me/agent:edge');
    expect(() => loadEnv({ ...base, TRUST_PROXY: 'yes' })).toThrow('TRUST_PROXY');
    expect(() => loadEnv({ ...base, DISCORD_CLEAR_GUILD_COMMANDS: 'abc' })).toThrow('guild IDs');
    expect(() => loadEnv({ ...base, AGENT_IMAGE: 'bad image' })).toThrow('AGENT_IMAGE');
    expect(() =>
      loadEnv({ ...base, DISCORD_DEV_GUILD_ID: '111', DISCORD_CLEAR_GUILD_COMMANDS: '111' }),
    ).toThrow('must not include DISCORD_DEV_GUILD_ID');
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
