import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  EmbedBuilder,
  PermissionFlagsBits,
} from 'discord.js';
import { runRawCommand } from '../services/rcon';
import { Logger } from '../utils/logger';
import type { SlashCommand } from '../types';

// Commands that must go through /stop (so the world is saved and backed up) or
// that grant permissions. Note: /rcon is still admin-only and fully trusted —
// mods can register their own aliases, so this is a guard rail, not a sandbox.
const BLOCKED_COMMANDS = new Set(['stop', 'op', 'deop']);

// Discord embed field values are limited to 1024 characters
const MAX_FIELD_LENGTH = 1024;

/** Strip a leading "/" and a "minecraft:" namespace, lowercase. */
function normalizeToken(token: string): string {
  return token.toLowerCase().replace(/^\//, '').replace(/^minecraft:/, '');
}

/**
 * Returns the blocked command name if `cmd` would run one, either directly
 * (`stop`, `/minecraft:stop`) or nested via `execute ... run <cmd>`.
 */
export function findBlockedCommand(cmd: string): string | undefined {
  const tokens = cmd.trim().split(/\s+/).map(normalizeToken);
  for (let i = 0; i < tokens.length; i++) {
    const isCommandPosition = i === 0 || tokens[i - 1] === 'run';
    if (isCommandPosition && BLOCKED_COMMANDS.has(tokens[i])) return tokens[i];
  }
  return undefined;
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 15)}\n…(truncated)`;
}

const command: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('rcon')
    .setDescription('Run a raw RCON command on the Minecraft server (admin only) 🔧')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addStringOption((opt) =>
      opt
        .setName('command')
        .setDescription('The Minecraft server command to run (without leading /)')
        .setRequired(true)
        .setMaxLength(256)
    ),

  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.deferReply({ ephemeral: true });

    const cmd = interaction.options.getString('command', true).trim();

    const blocked = findBlockedCommand(cmd);
    if (blocked) {
      await interaction.editReply({
        content: `❌ \`${blocked}\` is blocked via /rcon. Use \`/stop\` for server shutdown; manage ops on the server directly.`,
      });
      return;
    }

    try {
      Logger.info(`RCON admin command from ${interaction.user.tag}: ${cmd}`);
      const response = await runRawCommand(cmd);

      const embed = new EmbedBuilder()
        .setTitle('🔧 RCON Response')
        .setColor(0x5865f2)
        .addFields(
          { name: 'Command', value: `\`${cmd}\`` },
          {
            name: 'Response',
            // 8 chars of headroom for the code fence
            value: response.trim() ? `\`\`\`\n${truncate(response.trim(), MAX_FIELD_LENGTH - 8)}\n\`\`\`` : '_No output_',
          }
        )
        .setFooter({ text: `Executed by ${interaction.user.tag}` })
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
    } catch (error) {
      Logger.error('RCON command failed', error);
      await interaction.editReply({
        content: `❌ RCON command failed. Is the server running and RCON accessible?\n\`\`\`${error instanceof Error ? error.message : String(error)}\`\`\``,
      });
    }
  },
};

export default command;
