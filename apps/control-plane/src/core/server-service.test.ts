import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHarness, GUILD, type Harness } from '../testing/harness.js';
import { UserError } from './errors.js';

let h: Harness;

beforeEach(async () => {
  h = await createHarness();
});

afterEach(async () => {
  await h.close();
});

describe('status', () => {
  it('reports a guild without a server', async () => {
    const status = await h.service.status(GUILD);
    expect(status).toMatchObject({ server: null, online: false, state: null, agent: null });
  });

  it('reports an online host with its state and players', async () => {
    const { agent } = await h.pairAgent();
    agent.reportState('ready');
    agent.reportPlayers(['Alex']);
    const status = await h.service.status(GUILD);
    // A freshly paired host has not received the config yet
    expect(status).toMatchObject({ online: true, state: 'ready', pendingChanges: true });
    expect(status.players?.names).toEqual(['Alex']);
    expect(status.agent?.agentVersion).toBe('0.1.0');
  });
});

describe('requirements', () => {
  it('explains what is missing', async () => {
    await expect(h.service.start(GUILD, 'u')).rejects.toThrow('/setup start');
    await h.setUpServer();
    await expect(h.service.start(GUILD, 'u')).rejects.toThrow('No host is paired');
    const { agent } = await h.pairAgent();
    h.hub.disconnect(agent.hostId, agent);
    await expect(h.service.start(GUILD, 'u')).rejects.toThrow('offline');
  });
});

describe('lifecycle', () => {
  it('pushes pending config before starting and audits', async () => {
    const { agent, hostId } = await h.pairAgent();
    const result = await h.service.start(GUILD, 'user-1');
    expect(result).toEqual({ hostId, output: 'Starting.' });
    expect(agent.received.map((c) => c.type)).toEqual(['apply_config', 'start']);
    expect((await h.repo.getServer(GUILD))?.appliedVersion).toBe(1);
    expect(await h.repo.listAudit(GUILD)).toContainEqual(
      expect.objectContaining({ action: 'server.start', actorId: 'user-1' }),
    );

    await h.service.start(GUILD, 'user-1');
    expect(agent.sent('apply_config')).toHaveLength(1);
  });

  it('waits for the start outcome', async () => {
    const { agent, hostId } = await h.pairAgent();
    const outcome = h.service.waitForStartOutcome(hostId);
    agent.reportState('starting');
    agent.reportState('ready');
    await expect(outcome).resolves.toBe('ready');
  });

  it('stops and restarts', async () => {
    const { agent } = await h.pairAgent();
    expect(await h.service.stop(GUILD, 'u')).toMatch(/Stopped/);
    expect(agent.sent('stop')[0]?.warnSeconds).toBe(30);
    await h.service.restart(GUILD, 'u');
    expect(agent.received.map((c) => c.type)).toEqual(['stop', 'apply_config', 'restart']);
  });

  it('turns agent errors into user errors', async () => {
    const { agent } = await h.pairAgent();
    agent.reply = () => ({ ok: false, error: 'The server is starting.' });
    await expect(h.service.stop(GUILD, 'u')).rejects.toThrow(
      new UserError('The server is starting.'),
    );
  });

  it('returns logs', async () => {
    await h.pairAgent();
    expect(await h.service.logs(GUILD, 50)).toContain('Done');
  });
});

describe('console', () => {
  it('runs allowed commands and audits them', async () => {
    const { agent } = await h.pairAgent();
    expect(await h.service.console(GUILD, 'u', 'time set day')).toBe('ran time set day');
    agent.reply = () => ({ ok: true, output: '' });
    expect(await h.service.console(GUILD, 'u', 'say hi')).toBe('(no output)');
    const audit = await h.repo.listAudit(GUILD);
    expect(audit.filter((a) => a.action === 'server.command')).toHaveLength(2);
  });

  it('blocks dangerous commands even when offline', async () => {
    await expect(h.service.console(GUILD, 'u', 'execute as @a run stop')).rejects.toThrow(
      '`stop` can',
    );
    expect(await h.repo.listAudit(GUILD)).toContainEqual(
      expect.objectContaining({ action: 'server.command', ok: false }),
    );
  });
});

describe('updateConfig', () => {
  it('saves while the host is offline', async () => {
    await h.setUpServer();
    const { server, outcome } = await h.service.updateConfig(GUILD, 'u', 'config.motd', (c) => ({
      ...c,
      motd: 'Hi',
    }));
    expect(outcome).toBe('saved');
    expect(server.config.motd).toBe('Hi');
    expect(server.configVersion).toBe(2);
  });

  it('delivers to an online host and reports restart needs', async () => {
    const { agent } = await h.pairAgent();
    agent.reply = (c) =>
      c.type === 'apply_config' ? { ok: true, output: 'restart_required' } : 'silent';
    const { outcome, server } = await h.service.updateConfig(GUILD, 'u', 'x', (c) => ({
      ...c,
      motd: 'A',
    }));
    expect(outcome).toBe('restart_required');
    expect((await h.repo.getServer(GUILD))?.appliedVersion).toBe(server.configVersion);

    agent.reply = () => ({ ok: false, error: 'disk full' });
    const failed = await h.service.updateConfig(GUILD, 'u', 'x', (c) => ({ ...c, motd: 'B' }));
    expect(failed.outcome).toBe('saved');
  });

  it('needs a server', async () => {
    await expect(h.service.updateConfig(GUILD, 'u', 'x', (c) => c)).rejects.toThrow('/setup');
  });
});

describe('syncHost and runIfReady', () => {
  it('sends the config to a host that connects', async () => {
    const { agent, hostId } = await h.pairAgent();
    await h.service.syncHost(hostId);
    expect(agent.sent('apply_config')[0]).toMatchObject({ configVersion: 1, eulaAccepted: true });
    await h.service.syncHost('00000000-0000-4000-8000-000000000000');
  });

  it('runs live commands only when ready', async () => {
    expect(await h.service.runIfReady(GUILD, 'whitelist add Alex')).toBe(false);
    const { agent } = await h.pairAgent();
    expect(await h.service.runIfReady(GUILD, 'whitelist add Alex')).toBe(false);
    agent.reportState('ready');
    expect(await h.service.runIfReady(GUILD, 'whitelist add Alex')).toBe(true);
    agent.reply = () => ({ ok: false, error: 'nope' });
    expect(await h.service.runIfReady(GUILD, 'whitelist add Alex')).toBe(false);
  });
});

describe('unpair', () => {
  it('unlinks the host, disconnects its agent and audits', async () => {
    expect(await h.service.unpair(GUILD, 'admin')).toBe(false);
    const { agent, token } = await h.pairAgent();

    expect(await h.service.unpair(GUILD, 'admin')).toBe(true);
    expect(agent.closed).toEqual({ code: 4001, reason: 'host was unpaired' });
    expect(h.hub.isOnline(agent.hostId)).toBe(false);
    expect(await h.repo.findAgentByToken(token)).toBeNull();
    expect((await h.service.status(GUILD)).server?.hostId).toBeNull();
    expect(await h.repo.listAudit(GUILD)).toContainEqual(
      expect.objectContaining({ action: 'setup.reset', actorId: 'admin', ok: true }),
    );
  });
});
