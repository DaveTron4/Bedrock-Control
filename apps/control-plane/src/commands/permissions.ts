import { SlashCommandBuilder } from 'discord.js';
import { PERMISSION_LEVELS, type PermissionLevel } from '../core/permissions.js';
import { UserError } from '../core/errors.js';
import { COLORS } from '../discord/context.js';
import type { CommandDefinition } from '../discord/registry.js';

export const permissionsCommand: CommandDefinition = {
  name: 'permissions',
  data: new SlashCommandBuilder()
    .setName('permissions')
    .setDescription('Who can control the server')
    .addSubcommand((s) =>
      s
        .setName('set')
        .setDescription('Give a role a permission level')
        .addRoleOption((o) => o.setName('role').setDescription('Discord role').setRequired(true))
        .addStringOption((o) =>
          o
            .setName('level')
            .setDescription(
              'player: start and status · operator: stop and whitelist · admin: everything',
            )
            .setRequired(true)
            .addChoices(...PERMISSION_LEVELS.map((l) => ({ name: l, value: l }))),
        ),
    )
    .addSubcommand((s) => s.setName('list').setDescription('Show role levels'))
    .toJSON(),
  level: () => 'admin',
  async execute(ctx, { repo }) {
    if (ctx.subcommand === 'set') {
      const roleId = ctx.options.getRoleId('role');
      const level = ctx.options.getString('level') ?? '';
      if (!roleId || !(PERMISSION_LEVELS as readonly string[]).includes(level)) {
        throw new UserError('Pick a role and a level.');
      }
      await repo.setRoleLevel(ctx.guildId, roleId, level as PermissionLevel);
      await repo.audit({
        guildId: ctx.guildId,
        actorId: ctx.userId,
        action: 'permissions.set',
        detail: { roleId, level },
        ok: true,
      });
      await ctx.respond({ content: `<@&${roleId}> now has the **${level}** level.` });
      return;
    }

    const levels = await repo.getRoleLevels(ctx.guildId);
    const lines = [...levels].map(([roleId, level]) => `<@&${roleId}> → **${level}**`);
    await ctx.respond({
      embeds: [
        {
          color: COLORS.info,
          title: 'Permission levels',
          description:
            lines.length > 0 ? lines.join('\n') : 'No roles mapped. Everyone is a player.',
          footer: { text: 'Members with Manage Server are always admins.' },
        },
      ],
    });
  },
};
