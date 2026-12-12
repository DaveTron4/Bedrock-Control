import { SlashCommandBuilder } from 'discord.js';
import type { CommandDefinition } from '../discord/registry.js';

export const settingsCommand: CommandDefinition = {
  name: 'settings',
  data: new SlashCommandBuilder()
    .setName('settings')
    .setDescription('Bot settings for this Discord server')
    .addSubcommand((s) =>
      s
        .setName('idle-timeout')
        .setDescription('Stop the server after this many minutes with nobody online')
        .addIntegerOption((o) =>
          o
            .setName('minutes')
            .setDescription('5 to 120')
            .setRequired(true)
            .setMinValue(5)
            .setMaxValue(120),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName('channel')
        .setDescription('Where crash and idle-shutdown notifications go')
        .addChannelOption((o) =>
          o.setName('channel').setDescription('Text channel').setRequired(true),
        ),
    )
    .toJSON(),
  level: () => 'admin',
  async execute(ctx, { repo, servers }) {
    if (ctx.subcommand === 'channel') {
      const channelId = ctx.options.getChannelId('channel') ?? ctx.channelId;
      await repo.setNotificationChannel(ctx.guildId, channelId);
      await ctx.respond({ content: `Notifications will go to <#${channelId}>.` });
      return;
    }
    const minutes = ctx.options.getInteger('minutes') ?? 30;
    const { outcome } = await servers.updateConfig(
      ctx.guildId,
      ctx.userId,
      'settings.idle_timeout',
      (c) => ({
        ...c,
        idleTimeoutMinutes: minutes,
      }),
    );
    await ctx.respond({
      content:
        `The server will stop after **${minutes} minutes** with nobody online.` +
        (outcome === 'saved' ? ' The host is offline, so this applies when it reconnects.' : ''),
    });
  },
};
