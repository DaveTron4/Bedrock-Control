import { DEFAULT_CONFIG } from '@craftctl/config';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Database } from './client.js';
import { PAIRING_CODE_TTL_MS, Repository } from './repository.js';
import { createTestDatabase } from './testing.js';

let db: Database;
let handle: Awaited<ReturnType<typeof createTestDatabase>>;
let repo: Repository;

const GUILD = 'guild-1';

beforeEach(async () => {
  handle = await createTestDatabase();
  db = handle.db;
  repo = new Repository(db);
});

afterEach(async () => {
  await handle.close();
});

async function pairedGuild(guildId = GUILD) {
  await repo.acceptEula(guildId, 'admin');
  const code = await repo.createPairingCode(guildId);
  const paired = await repo.redeemPairingCode(code, '0.1.0');
  if (!paired) throw new Error('pairing failed');
  return paired;
}

describe('guilds and notifications', () => {
  it('stores the notification channel', async () => {
    expect(await repo.getNotificationChannel(GUILD)).toBeNull();
    await repo.setNotificationChannel(GUILD, 'chan-1');
    expect(await repo.getNotificationChannel(GUILD)).toBe('chan-1');
  });
});

describe('role permissions', () => {
  it('sets, updates and clears role levels', async () => {
    await repo.setRoleLevel(GUILD, 'mods', 'operator');
    await repo.setRoleLevel(GUILD, 'owners', 'admin');
    await repo.setRoleLevel(GUILD, 'mods', 'admin');
    expect(await repo.getRoleLevels(GUILD)).toEqual(
      new Map([
        ['mods', 'admin'],
        ['owners', 'admin'],
      ]),
    );

    await repo.setRoleLevel(GUILD, 'mods', 'player');
    expect(await repo.getRoleLevels(GUILD)).toEqual(new Map([['owners', 'admin']]));
  });
});

describe('servers and config', () => {
  it('creates the server with default config on EULA acceptance', async () => {
    expect(await repo.getServer(GUILD)).toBeNull();
    const server = await repo.acceptEula(GUILD, 'admin');
    expect(server).toMatchObject({
      guildId: GUILD,
      hostId: null,
      config: DEFAULT_CONFIG,
      configVersion: 1,
      appliedVersion: 0,
      state: 'stopped',
      eulaAccepted: true,
    });
  });

  it('keeps the existing config when the EULA is accepted again', async () => {
    await repo.acceptEula(GUILD, 'admin');
    await repo.updateConfig(GUILD, (c) => ({ ...c, motd: 'Hi' }));
    const again = await repo.acceptEula(GUILD, 'admin2');
    expect(again.config.motd).toBe('Hi');
  });

  it('validates and versions config updates', async () => {
    await repo.acceptEula(GUILD, 'admin');
    const updated = await repo.updateConfig(GUILD, (c) => ({ ...c, whitelist: ['Alex'] }));
    expect(updated.config.whitelist).toEqual(['Alex']);
    expect(updated.configVersion).toBe(2);

    await expect(repo.updateConfig(GUILD, (c) => ({ ...c, maxPlayers: 0 }))).rejects.toThrow();
    expect((await repo.getServer(GUILD))?.configVersion).toBe(2);
  });

  it('refuses to update config for a guild without a server', async () => {
    await expect(repo.updateConfig('nope', (c) => c)).rejects.toThrow('No server');
  });

  it('records applied versions and state by host', async () => {
    const { hostId } = await pairedGuild();
    const server = await repo.getServer(GUILD);
    if (!server) throw new Error('missing');
    await repo.markConfigApplied(server.id, 1);
    await repo.setServerStateByHost(hostId, 'ready');
    expect(await repo.getServerByHost(hostId)).toMatchObject({ appliedVersion: 1, state: 'ready' });
  });
});

describe('pairing', () => {
  it('redeems a code once for a working token', async () => {
    await repo.acceptEula(GUILD, 'admin');
    const code = await repo.createPairingCode(GUILD);
    expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

    const paired = await repo.redeemPairingCode(code.toLowerCase().replace('-', ''), '0.1.0');
    expect(paired).not.toBeNull();
    expect(await repo.redeemPairingCode(code, '0.1.0')).toBeNull();

    const agent = await repo.findAgentByToken(paired?.token ?? '');
    expect(agent).toMatchObject({ guildId: GUILD, hostId: paired?.hostId });
    expect((await repo.getServer(GUILD))?.hostId).toBe(paired?.hostId);
  });

  it('rejects expired and unknown codes', async () => {
    const issuedAt = new Date('2026-01-01T00:00:00Z');
    const code = await repo.createPairingCode(GUILD, issuedAt);
    const late = new Date(issuedAt.getTime() + PAIRING_CODE_TTL_MS + 1);
    expect(await repo.redeemPairingCode(code, '0.1.0', late)).toBeNull();
    expect(await repo.redeemPairingCode('AAAA-BBBB', '0.1.0')).toBeNull();
  });

  it('invalidates earlier unused codes when a new one is issued', async () => {
    const first = await repo.createPairingCode(GUILD);
    const second = await repo.createPairingCode(GUILD);
    expect(await repo.redeemPairingCode(first, '0.1.0')).toBeNull();
    expect(await repo.redeemPairingCode(second, '0.1.0')).not.toBeNull();
  });

  it('re-pairing replaces the old agent token', async () => {
    const first = await pairedGuild();
    const code = await repo.createPairingCode(GUILD);
    const second = await repo.redeemPairingCode(code, '0.2.0');

    expect(second?.hostId).toBe(first.hostId);
    expect(await repo.findAgentByToken(first.token)).toBeNull();
    expect(await repo.findAgentByToken(second?.token ?? '')).not.toBeNull();
  });

  it('unpairs a host, keeping the server and its config', async () => {
    expect(await repo.unpairHost(GUILD)).toBeNull();
    const { token, hostId } = await pairedGuild();
    await repo.updateConfig(GUILD, (config) => ({ ...config, motd: 'kept' }));

    expect(await repo.unpairHost(GUILD)).toBe(hostId);
    expect(await repo.findAgentByToken(token)).toBeNull();
    expect(await repo.getAgentStatus(GUILD)).toBeNull();
    const server = await repo.getServer(GUILD);
    expect(server).toMatchObject({ hostId: null, eulaAccepted: true, state: 'stopped' });
    expect(server?.config.motd).toBe('kept');
    expect(await repo.unpairHost(GUILD)).toBeNull();

    // A new pairing works afterwards
    const code = await repo.createPairingCode(GUILD);
    expect(await repo.redeemPairingCode(code, '0.1.0')).not.toBeNull();
  });

  it('tracks agent version and last seen time', async () => {
    const { token } = await pairedGuild();
    const agent = await repo.findAgentByToken(token);
    const seen = new Date('2026-02-02T10:00:00Z');
    await repo.touchAgent(
      agent?.agentId ?? '',
      { agentVersion: '0.3.0', protocolVersion: 1 },
      seen,
    );
    expect(await repo.getAgentStatus(GUILD)).toEqual({ agentVersion: '0.3.0', lastSeenAt: seen });
    expect(await repo.getAgentStatus('other')).toBeNull();
  });
});

describe('audit log', () => {
  it('appends entries', async () => {
    await repo.audit({ guildId: GUILD, actorId: 'u1', action: 'server.command', ok: true });
    await repo.audit({
      guildId: GUILD,
      actorId: 'u1',
      action: 'server.stop',
      detail: { reason: 'manual' },
      ok: false,
    });
    expect(await repo.listAudit(GUILD)).toEqual([
      { guildId: GUILD, actorId: 'u1', action: 'server.command', detail: {}, ok: true },
      {
        guildId: GUILD,
        actorId: 'u1',
        action: 'server.stop',
        detail: { reason: 'manual' },
        ok: false,
      },
    ]);
  });
});
