import { MINECRAFT_NAME } from '@craftctl/config';
import { SlashCommandBuilder } from 'discord.js';
import { UserError } from '../core/errors.js';
import { COLORS, type CommandContext } from '../discord/context.js';
import type { CommandDefinition, Services } from '../discord/registry.js';
import { describeOutcome } from './format.js';

function requireName(ctx: CommandContext): string {
  const name = (ctx.options.getString('name') ?? '').trim();
  if (!MINECRAFT_NAME.test(name)) {
    throw new UserError(
      `\`${name}\` isn't a valid Minecraft username (3–16 letters, digits or _).`,
    );
  }
  return name;
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

async function list(ctx: CommandContext, services: Services) {
  const status = await services.servers.status(ctx.guildId);
  if (status.state !== 'ready') {
    await ctx.respond({ content: "The server isn't running. Start it with `/server start`." });
    return;
  }
  const players = status.players;
  await ctx.respond({
    embeds: [
      {
        color: COLORS.info,
        title: players ? `${players.online}/${players.max} players online` : 'Players online',
        description: players
          ? players.names.join('\n') || 'Nobody is online.'
          : 'Checking… try again in a few seconds.',
      },
    ],
  });
}

async function whitelistAdd(ctx: CommandContext, services: Services) {
  const name = requireName(ctx);
  const { outcome } = await services.servers.updateConfig(
    ctx.guildId,
    ctx.userId,
    'players.whitelist.add',
    (config) => {
      if (config.whitelist.some((n) => sameName(n, name))) {
        throw new UserError(`**${name}** is already on the whitelist.`);
      }
      return { ...config, whitelist: [...config.whitelist, name] };
    },
  );
  const live = await services.servers.runIfReady(ctx.guildId, `whitelist add ${name}`);
  await ctx.respond({
    content: `Added **${name}** to the whitelist. ${
      live
        ? 'They can join now.'
        : outcome === 'saved'
          ? describeOutcome('saved')
          : 'They can join the next time the server starts.'
    }`,
  });
}

async function whitelistRemove(ctx: CommandContext, services: Services) {
  const name = requireName(ctx);
  await services.servers.updateConfig(
    ctx.guildId,
    ctx.userId,
    'players.whitelist.remove',
    (config) => {
      if (!config.whitelist.some((n) => sameName(n, name))) {
        throw new UserError(`**${name}** isn't on the whitelist.`);
      }
      return { ...config, whitelist: config.whitelist.filter((n) => !sameName(n, name)) };
    },
  );
  const live = await services.servers.runIfReady(ctx.guildId, `whitelist remove ${name}`);
  await ctx.respond({
    content: `Removed **${name}** from the whitelist.${live ? ' If they are online, they were kicked.' : ''}`,
  });
}

async function whitelistList(ctx: CommandContext, services: Services) {
  const server = await services.servers.requireServer(ctx.guildId);
  const { whitelist, whitelistEnabled } = server.config;
  await ctx.respond({
    embeds: [
      {
        color: COLORS.info,
        title: `Whitelist (${whitelist.length})`,
        description:
          whitelist.length > 0
            ? whitelist.join('\n')
            : 'Nobody yet. Add players with `/players whitelist add`.',
        footer: {
          text: whitelistEnabled
            ? 'Only these players can join.'
            : 'The whitelist is off: anyone can join.',
        },
      },
    ],
  });
}

export const playersCommand: CommandDefinition = {
  name: 'players',
  data: new SlashCommandBuilder()
    .setName('players')
    .setDescription('Who is online, and who may join')
    .addSubcommand((s) => s.setName('list').setDescription("Who's online"))
    .addSubcommandGroup((g) =>
      g
        .setName('whitelist')
        .setDescription('Players allowed to join')
        .addSubcommand((s) =>
          s
            .setName('add')
            .setDescription('Allow a player to join')
            .addStringOption((o) =>
              o.setName('name').setDescription('Minecraft username').setRequired(true),
            ),
        )
        .addSubcommand((s) =>
          s
            .setName('remove')
            .setDescription('Remove a player')
            .addStringOption((o) =>
              o.setName('name').setDescription('Minecraft username').setRequired(true),
            ),
        )
        .addSubcommand((s) => s.setName('list').setDescription('Show the whitelist')),
    )
    .toJSON(),
  level: (ctx) => (ctx.subcommandGroup === 'whitelist' ? 'operator' : 'player'),
  async execute(ctx, services) {
    if (ctx.subcommandGroup !== 'whitelist') return list(ctx, services);
    switch (ctx.subcommand) {
      case 'add':
        return whitelistAdd(ctx, services);
      case 'remove':
        return whitelistRemove(ctx, services);
      default:
        return whitelistList(ctx, services);
    }
  },
};
