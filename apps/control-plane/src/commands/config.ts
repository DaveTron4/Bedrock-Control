import { LOADERS, type Loader, type ServerConfig } from '@craftctl/config';
import { SlashCommandBuilder } from 'discord.js';
import { UserError } from '../core/errors.js';
import { COLORS, type CommandContext } from '../discord/context.js';
import type { CommandDefinition, Services } from '../discord/registry.js';
import { describeOutcome } from './format.js';

const WORLD_WARNING =
  'Worlds can be upgraded to newer versions but not downgraded. A backup is taken every time the server stops.';

async function show(ctx: CommandContext, services: Services) {
  const status = await services.servers.status(ctx.guildId);
  const server = status.server ?? (await services.servers.requireServer(ctx.guildId));
  const c = server.config;
  await ctx.respond({
    embeds: [
      {
        color: COLORS.info,
        title: 'Server config',
        fields: [
          { name: 'Version', value: c.version, inline: true },
          { name: 'Loader', value: c.loader, inline: true },
          { name: 'Memory', value: `${c.memoryGb} GB`, inline: true },
          { name: 'MOTD', value: c.motd || '—' },
          { name: 'Difficulty', value: c.difficulty, inline: true },
          { name: 'Game mode', value: c.gamemode, inline: true },
          { name: 'PvP', value: c.pvp ? 'on' : 'off', inline: true },
          { name: 'Max players', value: String(c.maxPlayers), inline: true },
          {
            name: 'Whitelist',
            value: c.whitelistEnabled ? `on (${c.whitelist.length})` : 'off',
            inline: true,
          },
          { name: 'Idle shutdown', value: `${c.idleTimeoutMinutes} min`, inline: true },
        ],
        footer: {
          text: `Config version ${server.configVersion}${status.pendingChanges ? ' · not yet on the host' : ''}`,
        },
      },
    ],
  });
}

async function change(
  ctx: CommandContext,
  services: Services,
  action: string,
  apply: (config: ServerConfig) => ServerConfig,
  describe: string,
  note?: string,
) {
  const { outcome } = await services.servers.updateConfig(ctx.guildId, ctx.userId, action, apply);
  await ctx.respond({
    content: [describe, describeOutcome(outcome), note].filter(Boolean).join('\n'),
  });
}

const SUBCOMMANDS: Record<string, (ctx: CommandContext, services: Services) => Promise<void>> = {
  show,
  async version(ctx, services) {
    const version = (ctx.options.getString('version') ?? '').trim().toLowerCase();
    await change(
      ctx,
      services,
      'config.version',
      (c) => ({ ...c, version }),
      `Minecraft version set to **${version}**.`,
      WORLD_WARNING,
    );
  },
  async loader(ctx, services) {
    const loader = ctx.options.getString('loader') ?? '';
    if (!(LOADERS as readonly string[]).includes(loader))
      throw new UserError(`Unknown loader \`${loader}\`.`);
    await change(
      ctx,
      services,
      'config.loader',
      (c) => ({ ...c, loader: loader as Loader }),
      `Server type set to **${loader}**.`,
      WORLD_WARNING,
    );
  },
  async motd(ctx, services) {
    const motd = ctx.options.getString('text') ?? '';
    await change(ctx, services, 'config.motd', (c) => ({ ...c, motd }), `MOTD set to: ${motd}`);
  },
  async memory(ctx, services) {
    const memoryGb = ctx.options.getInteger('gb') ?? 0;
    await change(
      ctx,
      services,
      'config.memory',
      (c) => ({ ...c, memoryGb }),
      `Memory set to **${memoryGb} GB**.`,
      'Make sure the host has this much free RAM plus about 1 GB.',
    );
  },
};

export const configCommand: CommandDefinition = {
  name: 'config',
  data: new SlashCommandBuilder()
    .setName('config')
    .setDescription('Minecraft server settings')
    .addSubcommand((s) => s.setName('show').setDescription('Show the current settings'))
    .addSubcommand((s) =>
      s
        .setName('version')
        .setDescription('Minecraft version')
        .addStringOption((o) =>
          o
            .setName('version')
            .setDescription('"latest" or a release like 1.21.4')
            .setRequired(true)
            .setMaxLength(16),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('loader')
        .setDescription('Server type (vanilla, or a mod/plugin loader)')
        .addStringOption((o) =>
          o
            .setName('loader')
            .setDescription('Server type')
            .setRequired(true)
            .addChoices(...LOADERS.map((l) => ({ name: l, value: l }))),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('motd')
        .setDescription('Message shown in the server list')
        .addStringOption((o) =>
          o.setName('text').setDescription('The message').setRequired(true).setMaxLength(256),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('memory')
        .setDescription('RAM for the server')
        .addIntegerOption((o) =>
          o
            .setName('gb')
            .setDescription('Gigabytes')
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(32),
        ),
    )
    .toJSON(),
  level: (ctx) => (ctx.subcommand === 'show' ? 'operator' : 'admin'),
  async execute(ctx, services) {
    const handler = SUBCOMMANDS[ctx.subcommand ?? ''];
    if (!handler) throw new Error(`unknown subcommand ${String(ctx.subcommand)}`);
    await handler(ctx, services);
  },
};
