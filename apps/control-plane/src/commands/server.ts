import { SlashCommandBuilder } from 'discord.js';
import { truncate } from '../core/blocklist.js';
import { COLORS, type CommandContext } from '../discord/context.js';
import type { CommandDefinition, Services } from '../discord/registry.js';
import { STATE_LABEL } from './format.js';

async function waitAndReport(ctx: CommandContext, services: Services, hostId: string) {
  try {
    const outcome = await services.servers.waitForStartOutcome(hostId);
    if (outcome === 'ready') {
      await ctx.respond({
        embeds: [
          {
            color: COLORS.ok,
            title: 'The server is ready',
            description: `Join in Minecraft at **${services.servers.joinAddress(hostId) ?? services.connectAddress}**`,
          },
        ],
      });
    } else {
      await ctx.respond({
        embeds: [
          {
            color: COLORS.error,
            title: 'The server stopped while starting',
            description: 'An admin can check `/server logs` to see why.',
          },
        ],
      });
    }
  } catch {
    await ctx.respond({
      embeds: [
        {
          color: COLORS.warn,
          title: 'Still starting…',
          description: 'This is taking a while. Check `/server status` in a minute.',
        },
      ],
    });
  }
}

async function start(ctx: CommandContext, services: Services) {
  await ctx.defer();
  const { hostId, output } = await services.servers.start(ctx.guildId, ctx.userId);
  await ctx.respond({
    embeds: [{ color: COLORS.info, title: 'Starting the server…', description: output }],
  });
  await waitAndReport(ctx, services, hostId);
}

async function stop(ctx: CommandContext, services: Services) {
  const confirmed = await ctx.confirm({
    confirmLabel: 'Stop the server',
    content:
      'Stop the Minecraft server? Players get a 30-second warning, then the world is saved and backed up.',
  });
  if (!confirmed) {
    await ctx.respond({ content: 'Cancelled.' });
    return;
  }
  await ctx.respond({
    content: '',
    embeds: [
      { color: COLORS.info, title: 'Stopping…', description: 'Players get a 30-second warning.' },
    ],
  });
  const output = await services.servers.stop(ctx.guildId, ctx.userId);
  await ctx.respond({
    embeds: [{ color: COLORS.ok, title: 'The server is stopped', description: output }],
  });
}

async function restart(ctx: CommandContext, services: Services) {
  await ctx.defer();
  const { hostId, output } = await services.servers.restart(ctx.guildId, ctx.userId);
  await ctx.respond({
    embeds: [{ color: COLORS.info, title: 'Restarting…', description: output }],
  });
  await waitAndReport(ctx, services, hostId);
}

async function status(ctx: CommandContext, services: Services) {
  const s = await services.servers.status(ctx.guildId);
  if (!s.server) {
    await ctx.respond({
      content: 'There is no server yet. An admin can run `/setup start`.',
      ephemeral: true,
    });
    return;
  }
  const { config } = s.server;
  const stateText = !s.online ? '🔌 Host offline' : s.state ? STATE_LABEL[s.state] : 'Unknown';
  const fields = [
    { name: 'State', value: stateText, inline: true },
    { name: 'Version', value: `${config.version} (${config.loader})`, inline: true },
    { name: 'Idle shutdown', value: `after ${config.idleTimeoutMinutes} min`, inline: true },
  ];
  if (s.state === 'ready') {
    fields.push(
      { name: 'Address', value: s.joinAddress ?? services.connectAddress, inline: true },
      {
        name: 'Players',
        value: s.players ? `${s.players.online}/${s.players.max}` : 'checking…',
        inline: true,
      },
    );
  }
  await ctx.respond({
    embeds: [
      {
        color: s.state === 'ready' ? COLORS.ok : COLORS.info,
        title: config.motd,
        fields,
        ...(s.pendingChanges
          ? { footer: { text: 'Some config changes have not reached the host yet.' } }
          : {}),
      },
    ],
  });
}

async function command(ctx: CommandContext, services: Services) {
  const cmd = ctx.options.getString('command') ?? '';
  await ctx.defer({ ephemeral: true });
  const output = await services.servers.console(ctx.guildId, ctx.userId, cmd);
  await ctx.respond({ content: `\`\`\`\n${output}\n\`\`\`` });
}

async function logs(ctx: CommandContext, services: Services) {
  const lines = ctx.options.getInteger('lines') ?? 100;
  await ctx.defer({ ephemeral: true });
  const text = await services.servers.logs(ctx.guildId, lines);
  await ctx.respond({
    content: `Last ${lines} log lines:`,
    files: [{ name: 'server.log', data: Buffer.from(truncate(text || '(empty)', 7_000_000)) }],
  });
}

const HANDLERS: Record<string, (ctx: CommandContext, services: Services) => Promise<void>> = {
  start,
  stop,
  restart,
  status,
  command,
  logs,
};

export const serverCommand: CommandDefinition = {
  name: 'server',
  data: new SlashCommandBuilder()
    .setName('server')
    .setDescription('Start, stop and check the Minecraft server')
    .addSubcommand((s) => s.setName('start').setDescription('Start the server'))
    .addSubcommand((s) => s.setName('stop').setDescription('Save, back up and stop the server'))
    .addSubcommand((s) => s.setName('restart').setDescription('Restart and apply config changes'))
    .addSubcommand((s) => s.setName('status').setDescription('Is it running, and who is on?'))
    .addSubcommand((s) =>
      s
        .setName('command')
        .setDescription('Run a console command (admins)')
        .addStringOption((o) =>
          o
            .setName('command')
            .setDescription('e.g. time set day')
            .setRequired(true)
            .setMaxLength(256),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('logs')
        .setDescription('Download recent server logs (admins)')
        .addIntegerOption((o) =>
          o
            .setName('lines')
            .setDescription('How many lines (default 100)')
            .setMinValue(1)
            .setMaxValue(500),
        ),
    )
    .toJSON(),
  level(ctx) {
    switch (ctx.subcommand) {
      case 'stop':
      case 'restart':
        return 'operator';
      case 'command':
      case 'logs':
        return 'admin';
      default:
        return 'player';
    }
  },
  async execute(ctx, services) {
    const handler = HANDLERS[ctx.subcommand ?? ''];
    if (!handler) throw new Error(`unknown subcommand ${String(ctx.subcommand)}`);
    await handler(ctx, services);
  },
};
