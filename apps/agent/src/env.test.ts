import { describe, expect, it } from 'vitest';
import { agentSocketUrl, loadEnv } from './env.js';

describe('loadEnv', () => {
  it('fills in defaults for the compose setup', () => {
    const env = loadEnv({});
    expect(env).toMatchObject({
      CONTROL_PLANE_URL: 'http://control-plane:8080',
      STATE_DIR: '/state',
      MC_CONTAINER_NAME: 'craftctl-mc',
      MC_RCON_HOST: 'craftctl-mc',
      MC_HOST_PORT: 25565,
      BACKUP_KEEP: 5,
    });
    expect(env.PAIR_CODE).toBeUndefined();
    expect(env.MC_PUBLIC_ADDRESS).toBeUndefined();
  });

  it('accepts a public join address and rejects junk', () => {
    expect(loadEnv({ MC_PUBLIC_ADDRESS: ' friends.joinmc.link ' }).MC_PUBLIC_ADDRESS).toBe(
      'friends.joinmc.link',
    );
    expect(loadEnv({ MC_PUBLIC_ADDRESS: '147.185.221.20:41234' }).MC_PUBLIC_ADDRESS).toBe(
      '147.185.221.20:41234',
    );
    expect(loadEnv({ MC_PUBLIC_ADDRESS: '' }).MC_PUBLIC_ADDRESS).toBeUndefined();
    expect(() => loadEnv({ MC_PUBLIC_ADDRESS: 'https://example.com/x' })).toThrow(
      'MC_PUBLIC_ADDRESS',
    );
    expect(() => loadEnv({ MC_PUBLIC_ADDRESS: 'example.com:70000' })).toThrow('MC_PUBLIC_ADDRESS');
  });

  it('treats an empty PAIR_CODE as unset and parses numbers', () => {
    const env = loadEnv({ PAIR_CODE: '  ', MC_HOST_PORT: '25570', MC_RCON_HOST: 'localhost' });
    expect(env.PAIR_CODE).toBeUndefined();
    expect(env.MC_HOST_PORT).toBe(25570);
    expect(env.MC_RCON_HOST).toBe('localhost');
  });

  it('explains invalid values', () => {
    expect(() => loadEnv({ MC_HOST_PORT: '99999' })).toThrow('MC_HOST_PORT');
    expect(() => loadEnv({ CONTROL_PLANE_URL: 'nope' })).toThrow('CONTROL_PLANE_URL');
  });
});

describe('agentSocketUrl', () => {
  it('switches to the WebSocket scheme', () => {
    expect(agentSocketUrl('http://control-plane:8080')).toBe('ws://control-plane:8080/agent');
    expect(agentSocketUrl('https://cp.example.com/')).toBe('wss://cp.example.com/agent');
  });
});
