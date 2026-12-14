import { createFakeCommandContext, type FakeContextInit } from '@craftctl/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CommandRegistry } from '../discord/registry.js';
import { createHarness, GUILD, type Harness } from '../testing/harness.js';
import { servicesFor } from '../testing/services.js';
import { ALL_COMMANDS } from './index.js';

let h: Harness;
const registry = new CommandRegistry(ALL_COMMANDS);

beforeEach(async () => {
  h = await createHarness();
});
afterEach(async () => {
  await h.close();
});

/** Run a command as an admin (Manage Server) unless the init says otherwise. */
async function run(commandName: string, init: FakeContextInit = {}) {
  const ctx = createFakeCommandContext({ manageGuild: true, commandName, ...init });
  await registry.dispatch(ctx, servicesFor(h));
  return ctx;
}

describe('registry contents', () => {
  it('has unique names that match the registration JSON', () => {
    const names = ALL_COMMANDS.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    for (const command of ALL_COMMANDS) expect(command.data.name).toBe(command.name);
  });
});

describe('/help', () => {
  it('lists commands for everyone', async () => {
    const ctx = await run('help', { manageGuild: false });
    expect(ctx.lastText()).toContain('/server start');
    expect(ctx.last?.ephemeral).toBe(true);
  });
});

describe('/setup', () => {
  it('accepts the EULA, sets the channel and returns a pairing code', async () => {
    const ctx = await run('setup', { subcommand: 'start', channelId: 'chan-9' });
    expect(ctx.prompts[0]?.confirmLabel).toMatch(/EULA/);
    expect(ctx.lastText()).toMatch(/Pairing code: [A-Z2-9]{4}-[A-Z2-9]{4}/);
    expect(ctx.lastText()).toContain('docker compose up -d');
    expect(ctx.lastText()).toContain('CONTROL_PLANE_URL=http://control-plane:8080');
    const file = ctx.last?.files?.[0];
    expect(file?.name).toBe('compose.yaml');
    const compose = file?.data.toString() ?? '';
    const code = /Pairing code: (\S+)/.exec(ctx.lastText())?.[1] ?? 'missing';
    expect(compose).toContain(`PAIR_CODE: "${code}"`);
    expect(compose).toContain('CONTROL_PLANE_URL: "http://control-plane:8080"');
    expect(compose).toContain('image: "ghcr.io/owner/craftctl-agent:stable"');
    expect((await h.repo.getServer(GUILD))?.eulaAccepted).toBe(true);
    expect(await h.repo.getNotificationChannel(GUILD)).toBe('chan-9');
  });

  it('does nothing when the EULA is declined', async () => {
    const ctx = await run('setup', { subcommand: 'start', confirm: false });
    expect(ctx.lastText()).toBe('Setup cancelled.');
    expect(await h.repo.getServer(GUILD)).toBeNull();
  });

  it('is admin only', async () => {
    const ctx = await run('setup', { subcommand: 'start', manageGuild: false });
    expect(ctx.lastText()).toContain('**admin**');
  });

  it('unlinks the host after confirmation', async () => {
    let ctx = await run('setup', { subcommand: 'reset' });
    expect(ctx.lastText()).toContain('nothing to reset');

    const { agent } = await h.pairAgent();
    ctx = await run('setup', { subcommand: 'reset', confirm: false });
    expect(ctx.lastText()).toBe('Cancelled.');
    expect(agent.closed).toBeNull();

    ctx = await run('setup', { subcommand: 'reset' });
    expect(ctx.prompts[0]?.confirmLabel).toBe('Unlink the host');
    expect(ctx.lastText()).toContain('unlinked');
    expect(agent.closed?.code).toBe(4001);
    expect((await h.repo.getServer(GUILD))?.hostId).toBeNull();
  });

  it('only lets admins reset', async () => {
    await h.pairAgent();
    const ctx = await run('setup', { subcommand: 'reset', manageGuild: false });
    expect(ctx.lastText()).toContain('**admin**');
  });

  it('rejects an unknown subcommand', async () => {
    const ctx = await run('setup', { subcommand: 'explode' });
    expect(ctx.lastText()).toMatch(/Something went wrong/);
  });

  it('shows status before and after pairing', async () => {
    let ctx = await run('setup', { subcommand: 'status' });
    expect(ctx.lastText()).toMatch(/Not connected/);
    const { token } = await h.pairAgent();
    const agentRecord = await h.repo.findAgentByToken(token);
    await h.repo.touchAgent(agentRecord?.agentId ?? '', {});
    ctx = await run('setup', { subcommand: 'status' });
    expect(ctx.lastText()).toMatch(/All set/);
    expect(ctx.lastText()).toContain('0.1.0');
    expect(ctx.lastText()).toContain('just now');
  });
});

describe('/server', () => {
  it('starts and reports when ready', async () => {
    const { agent } = await h.pairAgent();
    const pending = run('server', { subcommand: 'start', manageGuild: false });
    await expect.poll(() => agent.sent('start').length).toBe(1);
    agent.reportState('ready');
    const ctx = await pending;
    expect(ctx.deferred).toEqual({ ephemeral: false });
    expect(ctx.allText()).toContain('Starting the server');
    expect(ctx.lastText()).toContain('Join in Minecraft at **localhost**');
  });

  it("uses the host's own join address when its agent reports one", async () => {
    const { agent } = await h.pairAgent(GUILD, { joinAddress: 'friends.joinmc.link' });
    const pending = run('server', { subcommand: 'start' });
    await expect.poll(() => agent.sent('start').length).toBe(1);
    agent.reportState('ready');
    expect((await pending).lastText()).toContain('Join in Minecraft at **friends.joinmc.link**');

    const ctx = await run('server', { subcommand: 'status' });
    expect(ctx.lastText()).toContain('friends.joinmc.link');
    expect(ctx.lastText()).not.toContain('localhost');
  });

  it('reports a failed start', async () => {
    const { agent } = await h.pairAgent();
    const pending = run('server', { subcommand: 'start' });
    await expect.poll(() => agent.sent('start').length).toBe(1);
    agent.reportState('starting');
    agent.reportState('stopped');
    expect((await pending).lastText()).toContain('stopped while starting');
  });

  it('says when a start takes too long', async () => {
    await h.pairAgent();
    const ctx = await run('server', { subcommand: 'start' });
    expect(ctx.lastText()).toContain('Still starting');
  });

  it('explains a missing setup', async () => {
    const ctx = await run('server', { subcommand: 'start' });
    expect(ctx.lastText()).toContain('/setup start');
  });

  it('stops after confirmation', async () => {
    const { agent } = await h.pairAgent();
    const ctx = await run('server', { subcommand: 'stop' });
    expect(ctx.lastText()).toContain('Backup saved');
    expect(agent.sent('stop')).toHaveLength(1);

    const cancelled = await run('server', { subcommand: 'stop', confirm: false });
    expect(cancelled.lastText()).toBe('Cancelled.');
    expect(agent.sent('stop')).toHaveLength(1);
  });

  it('needs operator to stop', async () => {
    await h.pairAgent();
    const ctx = await run('server', { subcommand: 'stop', manageGuild: false });
    expect(ctx.lastText()).toContain('**operator**');
  });

  it('restarts', async () => {
    const { agent } = await h.pairAgent();
    const pending = run('server', { subcommand: 'restart' });
    await expect.poll(() => agent.sent('restart').length).toBe(1);
    agent.reportState('ready');
    expect((await pending).lastText()).toContain('ready');
  });

  it('shows status', async () => {
    let ctx = await run('server', { subcommand: 'status' });
    expect(ctx.lastText()).toContain('no server yet');

    await h.setUpServer();
    ctx = await run('server', { subcommand: 'status', manageGuild: false });
    expect(ctx.lastText()).toContain('Host offline');

    const { agent } = await h.pairAgent();
    agent.reportState('ready');
    ctx = await run('server', { subcommand: 'status' });
    expect(ctx.lastText()).toContain('Running');
    expect(ctx.lastText()).toContain('localhost');
    expect(ctx.lastText()).toContain('checking');
    agent.reportPlayers(['Alex', 'Sam']);
    ctx = await run('server', { subcommand: 'status' });
    expect(ctx.lastText()).toContain('2/10');
    expect(ctx.lastText()).toContain('not reached the host');
  });

  it('runs console commands and blocks dangerous ones', async () => {
    await h.pairAgent();
    let ctx = await run('server', { subcommand: 'command', options: { command: 'time set day' } });
    expect(ctx.lastText()).toContain('ran time set day');
    ctx = await run('server', { subcommand: 'command', options: { command: 'stop' } });
    expect(ctx.lastText()).toContain("can't be run from Discord");
  });

  it('sends logs as a file', async () => {
    await h.pairAgent();
    const ctx = await run('server', { subcommand: 'logs', options: { lines: 20 } });
    expect(ctx.last?.files?.[0]?.name).toBe('server.log');
    expect(ctx.last?.files?.[0]?.data.toString()).toContain('Done');
  });

  it('rejects an unknown subcommand', async () => {
    const ctx = await run('server', { subcommand: 'explode' });
    expect(ctx.lastText()).toMatch(/Something went wrong/);
  });
});

describe('/players', () => {
  it('lists players only while running', async () => {
    let ctx = await run('players', { subcommand: 'list' });
    expect(ctx.lastText()).toContain("isn't running");
    const { agent } = await h.pairAgent();
    agent.reportState('ready');
    ctx = await run('players', { subcommand: 'list' });
    expect(ctx.lastText()).toContain('Checking');
    agent.reportPlayers([]);
    ctx = await run('players', { subcommand: 'list' });
    expect(ctx.lastText()).toContain('Nobody is online');
    agent.reportPlayers(['Alex']);
    ctx = await run('players', { subcommand: 'list' });
    expect(ctx.lastText()).toContain('1/10 players online\nAlex');
  });

  const wl = (subcommand: string, name?: string): FakeContextInit => ({
    subcommandGroup: 'whitelist',
    subcommand,
    ...(name === undefined ? {} : { options: { name } }),
  });

  it('adds and removes whitelist entries while offline', async () => {
    await h.setUpServer();
    let ctx = await run('players', wl('add', 'Alex'));
    expect(ctx.lastText()).toContain('Added **Alex**');
    expect(ctx.lastText()).toContain('offline');
    ctx = await run('players', wl('add', 'alex'));
    expect(ctx.lastText()).toContain('already on the whitelist');
    ctx = await run('players', wl('list'));
    expect(ctx.lastText()).toContain('Whitelist (1)\nAlex');
    expect(ctx.lastText()).toContain('Only these players');
    ctx = await run('players', wl('remove', 'ALEX'));
    expect(ctx.lastText()).toContain('Removed **ALEX**');
    ctx = await run('players', wl('remove', 'Alex'));
    expect(ctx.lastText()).toContain("isn't on the whitelist");
    ctx = await run('players', wl('list'));
    expect(ctx.lastText()).toContain('Nobody yet');
  });

  it('applies whitelist changes live when running', async () => {
    const { agent } = await h.pairAgent();
    let ctx = await run('players', wl('add', 'Alex'));
    expect(ctx.lastText()).toContain('next time the server starts');
    agent.reportState('ready');
    ctx = await run('players', wl('add', 'Sam'));
    expect(ctx.lastText()).toContain('They can join now');
    ctx = await run('players', wl('remove', 'Sam'));
    expect(ctx.lastText()).toContain('kicked');
    expect(agent.sent('rcon').map((c) => c.command)).toEqual([
      'whitelist add Sam',
      'whitelist remove Sam',
    ]);
  });

  it('rejects invalid usernames', async () => {
    await h.setUpServer();
    const ctx = await run('players', wl('add', 'bad name; op me'));
    expect(ctx.lastText()).toContain("isn't a valid Minecraft username");
  });

  it('needs operator for the whitelist', async () => {
    const ctx = await run('players', { ...wl('list'), manageGuild: false });
    expect(ctx.lastText()).toContain('**operator**');
  });
});

describe('/config', () => {
  it('shows the config', async () => {
    await h.setUpServer();
    const ctx = await run('config', { subcommand: 'show' });
    expect(ctx.lastText()).toContain('latest');
    expect(ctx.lastText()).toContain('Config version 1');
  });

  it('needs a server to show', async () => {
    const ctx = await run('config', { subcommand: 'show' });
    expect(ctx.lastText()).toContain('/setup start');
  });

  it('changes version, loader, motd and memory', async () => {
    await h.setUpServer();
    let ctx = await run('config', { subcommand: 'version', options: { version: ' 1.21.4 ' } });
    expect(ctx.lastText()).toContain('**1.21.4**');
    expect(ctx.lastText()).toContain('not downgraded');
    ctx = await run('config', { subcommand: 'loader', options: { loader: 'fabric' } });
    expect(ctx.lastText()).toContain('**fabric**');
    ctx = await run('config', { subcommand: 'motd', options: { text: 'Hi friends' } });
    expect(ctx.lastText()).toContain('MOTD set to: Hi friends');
    ctx = await run('config', { subcommand: 'memory', options: { gb: 4 } });
    expect(ctx.lastText()).toContain('**4 GB**');
    const config = (await h.repo.getServer(GUILD))?.config;
    expect(config).toMatchObject({
      version: '1.21.4',
      loader: 'fabric',
      motd: 'Hi friends',
      memoryGb: 4,
    });
  });

  it('reports invalid values', async () => {
    await h.setUpServer();
    let ctx = await run('config', { subcommand: 'version', options: { version: 'banana' } });
    expect(ctx.lastText()).toContain("isn't allowed");
    ctx = await run('config', { subcommand: 'loader', options: { loader: 'quilt' } });
    expect(ctx.lastText()).toContain('Unknown loader');
    ctx = await run('config', { subcommand: 'nope' });
    expect(ctx.lastText()).toMatch(/Something went wrong/);
  });

  it('tells the user to restart when needed', async () => {
    const { agent } = await h.pairAgent();
    agent.reply = (c) =>
      c.type === 'apply_config' ? { ok: true, output: 'restart_required' } : 'silent';
    const ctx = await run('config', { subcommand: 'motd', options: { text: 'New' } });
    expect(ctx.lastText()).toContain('/server restart');
  });

  it('lets operators view but not change', async () => {
    await h.setUpServer();
    await h.repo.setRoleLevel(GUILD, 'ops', 'operator');
    const view = await run('config', { subcommand: 'show', manageGuild: false, roleIds: ['ops'] });
    expect(view.lastText()).toContain('Server config');
    const edit = await run('config', {
      subcommand: 'motd',
      manageGuild: false,
      roleIds: ['ops'],
      options: { text: 'x' },
    });
    expect(edit.lastText()).toContain('**admin**');
  });
});

describe('/settings', () => {
  it('sets the idle timeout', async () => {
    await h.setUpServer();
    let ctx = await run('settings', { subcommand: 'idle-timeout', options: { minutes: 10 } });
    expect(ctx.lastText()).toContain('**10 minutes**');
    expect(ctx.lastText()).toContain('offline');
    expect((await h.repo.getServer(GUILD))?.config.idleTimeoutMinutes).toBe(10);
    await h.pairAgent();
    ctx = await run('settings', { subcommand: 'idle-timeout', options: { minutes: 15 } });
    expect(ctx.lastText()).not.toContain('offline');
  });

  it('sets the notification channel', async () => {
    const ctx = await run('settings', { subcommand: 'channel', options: { channel: 'chan-2' } });
    expect(ctx.lastText()).toContain('<#chan-2>');
    expect(await h.repo.getNotificationChannel(GUILD)).toBe('chan-2');
  });
});

describe('/permissions', () => {
  it('sets and lists role levels', async () => {
    let ctx = await run('permissions', { subcommand: 'list' });
    expect(ctx.lastText()).toContain('Everyone is a player');
    ctx = await run('permissions', {
      subcommand: 'set',
      options: { role: 'r1', level: 'operator' },
    });
    expect(ctx.lastText()).toContain('<@&r1> now has the **operator** level');
    ctx = await run('permissions', { subcommand: 'list' });
    expect(ctx.lastText()).toContain('<@&r1> → **operator**');
    expect(await h.repo.listAudit(GUILD)).toContainEqual(
      expect.objectContaining({ action: 'permissions.set' }),
    );
  });

  it('validates input', async () => {
    const ctx = await run('permissions', {
      subcommand: 'set',
      options: { role: 'r1', level: 'god' },
    });
    expect(ctx.lastText()).toContain('Pick a role and a level');
  });
});
