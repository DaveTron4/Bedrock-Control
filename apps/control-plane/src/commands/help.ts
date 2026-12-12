import { SlashCommandBuilder } from 'discord.js';
import { COLORS } from '../discord/context.js';
import type { CommandDefinition } from '../discord/registry.js';

export const helpCommand: CommandDefinition = {
  name: 'help',
  data: new SlashCommandBuilder().setName('help').setDescription('What this bot can do').toJSON(),
  level: () => 'player',
  async execute(ctx) {
    await ctx.respond({
      ephemeral: true,
      embeds: [
        {
          color: COLORS.info,
          title: 'craftctl',
          description:
            'Run your Minecraft server from Discord. It stops itself when nobody is playing.',
          fields: [
            {
              name: 'Everyone',
              value: '`/server start` · `/server status` · `/players list`',
            },
            {
              name: 'Operators',
              value: '`/server stop` · `/server restart` · `/players whitelist` · `/config show`',
            },
            {
              name: 'Admins',
              value:
                '`/setup start` · `/setup status` · `/config …` · `/settings …` · `/permissions …` · `/server command` · `/server logs`',
            },
          ],
          footer: { text: 'Members with Manage Server are always admins.' },
        },
      ],
    });
  },
};
