import { PAIRING_CODE_TTL_MS } from '@craftctl/db';
import { SlashCommandBuilder } from 'discord.js';
import { COLORS } from '../discord/context.js';
import type { CommandDefinition } from '../discord/registry.js';
import { timeAgo, yesNo } from './format.js';

const EULA_URL = 'https://aka.ms/MinecraftEULA';

export const setupCommand: CommandDefinition = {
  name: 'setup',
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Connect a machine to run your Minecraft server')
    .addSubcommand((s) =>
      s
        .setName('start')
        .setDescription('Get a pairing code for the machine that will host the server'),
    )
    .addSubcommand((s) => s.setName('status').setDescription('Check the pairing and the host'))
    .toJSON(),
  level: () => 'admin',
  async execute(ctx, { repo, servers, agentControlPlaneUrl }) {
    if (ctx.subcommand === 'status') {
      const status = await servers.status(ctx.guildId);
      const server = status.server;
      const lastSeen = status.agent?.lastSeenAt;
      await ctx.respond({
        ephemeral: true,
        embeds: [
          {
            color: status.online ? COLORS.ok : COLORS.warn,
            title: 'Setup status',
            fields: [
              {
                name: 'Minecraft EULA accepted',
                value: yesNo(server?.eulaAccepted ?? false),
                inline: true,
              },
              { name: 'Host paired', value: yesNo(server?.hostId != null), inline: true },
              { name: 'Agent online', value: yesNo(status.online), inline: true },
              { name: 'Agent version', value: status.agent?.agentVersion ?? '—', inline: true },
              { name: 'Last seen', value: lastSeen ? timeAgo(lastSeen) : 'never', inline: true },
            ],
            footer: status.online
              ? { text: 'All set. Try /server start.' }
              : { text: 'Not connected. Run /setup start and start the agent with the code.' },
          },
        ],
      });
      return;
    }

    const accepted = await ctx.confirm({
      ephemeral: true,
      confirmLabel: 'I accept the Minecraft EULA',
      embeds: [
        {
          color: COLORS.info,
          title: 'Set up your Minecraft server',
          description: [
            'This connects **your own machine** (or a cloud server you control) to this Discord server.',
            '',
            `Running a Minecraft server requires accepting the [Minecraft EULA](${EULA_URL}).`,
            'Notifications (crashes, idle shutdowns) will go to this channel. Change it with `/settings channel`.',
          ].join('\n'),
        },
      ],
    });
    if (!accepted) {
      await ctx.respond({ content: 'Setup cancelled.', embeds: [] });
      return;
    }

    await repo.acceptEula(ctx.guildId, ctx.userId);
    await repo.setNotificationChannel(ctx.guildId, ctx.channelId);
    const code = await repo.createPairingCode(ctx.guildId);
    await repo.audit({
      guildId: ctx.guildId,
      actorId: ctx.userId,
      action: 'setup.start',
      ok: true,
    });

    const minutes = PAIRING_CODE_TTL_MS / 60_000;
    await ctx.respond({
      content: '',
      embeds: [
        {
          color: COLORS.ok,
          title: `Pairing code: ${code}`,
          description: [
            'On the machine that will run the Minecraft server, in its craftctl agent folder (`deploy/agent`, or the repo root for the all-in-one local setup):',
            '',
            `1. In \`.env\`, set \`PAIR_CODE=${code}\` and \`CONTROL_PLANE_URL=${agentControlPlaneUrl}\`.`,
            '2. Run `docker compose up -d agent`.',
            '3. Check here with `/setup status`.',
            '',
            `The code works once and expires in ${minutes} minutes. Pairing again replaces the old host.`,
          ].join('\n'),
        },
      ],
    });
  },
};
