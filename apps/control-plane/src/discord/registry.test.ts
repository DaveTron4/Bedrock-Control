import { createFakeCommandContext } from '@craftctl/test-utils';
import { SlashCommandBuilder } from 'discord.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { UserError } from '../core/errors.js';
import { AgentOfflineError, AgentTimeoutError } from '../hub/agent-hub.js';
import { createHarness, GUILD, type Harness } from '../testing/harness.js';
import { servicesFor } from '../testing/services.js';
import { CommandRegistry, userMessage, type CommandDefinition } from './registry.js';

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});
afterEach(async () => {
  await h.close();
});

const execute = vi.fn<CommandDefinition['execute']>();
const command: CommandDefinition = {
  name: 'demo',
  data: new SlashCommandBuilder().setName('demo').setDescription('Demo').toJSON(),
  level: (ctx) =>
    ctx.subcommand === 'admin' ? 'admin' : ctx.subcommand === 'op' ? 'operator' : 'player',
  execute,
};

describe('CommandRegistry', () => {
  it('exposes registration JSON', () => {
    expect(new CommandRegistry([command]).toJSON()).toEqual([command.data]);
  });

  it('runs player commands for everyone', async () => {
    const ctx = createFakeCommandContext({ commandName: 'demo' });
    await new CommandRegistry([command]).dispatch(ctx, servicesFor(h));
    expect(execute).toHaveBeenCalledOnce();
  });

  it('denies members below the required level', async () => {
    execute.mockClear();
    const ctx = createFakeCommandContext({ commandName: 'demo', subcommand: 'admin' });
    await new CommandRegistry([command]).dispatch(ctx, servicesFor(h));
    expect(execute).not.toHaveBeenCalled();
    expect(ctx.lastText()).toContain('**admin**');
    expect(ctx.last?.ephemeral).toBe(true);
  });

  it('allows mapped roles and Manage Server', async () => {
    await h.repo.setRoleLevel(GUILD, 'role-op', 'operator');
    execute.mockClear();
    const registry = new CommandRegistry([command]);
    await registry.dispatch(
      createFakeCommandContext({ commandName: 'demo', subcommand: 'op', roleIds: ['role-op'] }),
      servicesFor(h),
    );
    await registry.dispatch(
      createFakeCommandContext({ commandName: 'demo', subcommand: 'admin', manageGuild: true }),
      servicesFor(h),
    );
    expect(execute).toHaveBeenCalledTimes(2);
  });

  it('answers unknown commands', async () => {
    const ctx = createFakeCommandContext({ commandName: 'nope' });
    await new CommandRegistry([command]).dispatch(ctx, servicesFor(h));
    expect(ctx.lastText()).toBe('Unknown command.');
  });

  it('shows user errors and hides unexpected ones', async () => {
    const log = vi.fn();
    const registry = new CommandRegistry([command], log);
    execute.mockRejectedValueOnce(new UserError('Be nicer'));
    const ctx = createFakeCommandContext({ commandName: 'demo' });
    await registry.dispatch(ctx, servicesFor(h));
    expect(ctx.lastText()).toBe('Be nicer');

    execute.mockRejectedValueOnce(new Error('db exploded'));
    const ctx2 = createFakeCommandContext({ commandName: 'demo' });
    await registry.dispatch(ctx2, servicesFor(h));
    expect(ctx2.lastText()).toMatch(/Something went wrong/);
    expect(log).toHaveBeenCalledOnce();
  });
});

describe('userMessage', () => {
  it('maps known errors', () => {
    expect(userMessage(new AgentOfflineError())).toMatch(/offline/);
    expect(userMessage(new AgentTimeoutError('start'))).toMatch(/in time/);
    const zod = z.object({ a: z.number({ error: 'must be a number' }) }).safeParse({ a: 'x' });
    expect(userMessage(zod.error)).toMatch(/must be a number/);
    expect(userMessage('boom')).toBeNull();
  });
});
