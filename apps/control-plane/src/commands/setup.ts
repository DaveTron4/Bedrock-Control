import { PAIRING_CODE_TTL_MS } from '@craftctl/db';
import { SlashCommandBuilder } from 'discord.js';
import { renderAgentCompose } from '../core/agent-bundle.js';
import { COLORS, type CommandContext } from '../discord/context.js';
import type { CommandDefinition, Services } from '../discord/registry.js';
import { timeAgo, yesNo } from './format.js';

const EULA_URL = 'https://aka.ms/MinecraftEULA';
const DOCKER_URL = 'https://docs.docker.com/get-started/get-docker/';

async function status(ctx: CommandContext, { servers }: Services) {
  const s = await servers.status(ctx.guildId);
  const lastSeen = s.agent?.lastSeenAt;
  await ctx.respond({
    ephemeral: true,
    embeds: [
      {
        color: s.online ? COLORS.ok : COLORS.warn,
        title: 'Setup status',
        fields: [
          {
            name: 'Minecraft EULA accepted',
            value: yesNo(s.server?.eulaAccepted ?? false),
            inline: true,
          },
          { name: 'Host paired', value: yesNo(s.server?.hostId != null), inline: true },
          { name: 'Agent online', value: yesNo(s.online), inline: true },
          { name: 'Agent version', value: s.agent?.agentVersion ?? '—', inline: true },
          { name: 'Last seen', value: lastSeen ? timeAgo(lastSeen) : 'never', inline: true },
        ],
        footer: s.online
          ? { text: 'All set. Try /server start.' }
          : { text: 'Not connected. Run /setup start and start the agent with the code.' },
      },
    ],
  });
}

async function start(ctx: CommandContext, services: Services) {
  const { repo, agentControlPlaneUrl, agentImage } = services;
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
  await repo.audit({ guildId: ctx.guildId, actorId: ctx.userId, action: 'setup.start', ok: true });

  const compose = renderAgentCompose({
    controlPlaneUrl: agentControlPlaneUrl,
    pairCode: code,
    image: agentImage,
  });
  const minutes = PAIRING_CODE_TTL_MS / 60_000;
  await ctx.respond({
    content: '',
    embeds: [
      {
        color: COLORS.ok,
        title: `Pairing code: ${code}`,
        description: [
          'On the machine that will run Minecraft (it needs to be on while people play):',
          '',
          `1. Install [Docker Desktop](${DOCKER_URL}) and start it.`,
          '2. Make a new folder and save the attached `compose.yaml` in it.',
          '3. Open a terminal in that folder and run `docker compose up -d`.',
          '4. Check here with `/setup status`.',
          '',
          `Already have an agent folder? Set \`PAIR_CODE=${code}\` and \`CONTROL_PLANE_URL=${agentControlPlaneUrl}\` in its \`.env\` instead, then run \`docker compose up -d\`.`,
          '',
          `The code works once and expires in ${minutes} minutes. Pairing again replaces the old host. Keep the file private until then.`,
        ].join('\n'),
      },
    ],
    files: [{ name: 'compose.yaml', data: Buffer.from(compose) }],
  });
}

async function reset(ctx: CommandContext, { servers }: Services) {
  const server = await servers.status(ctx.guildId);
  if (server.server?.hostId == null) {
    await ctx.respond({
      content: 'No host is paired, so there is nothing to reset.',
      ephemeral: true,
    });
    return;
  }
  const confirmed = await ctx.confirm({
    ephemeral: true,
    confirmLabel: 'Unlink the host',
    content:
      "Unlink the host machine? Its agent disconnects and can't control the server any more. Your settings, whitelist and the world on that machine are kept. Pair a machine again with `/setup start`.",
  });
  if (!confirmed) {
    await ctx.respond({ content: 'Cancelled.' });
    return;
  }
  await servers.unpair(ctx.guildId, ctx.userId);
  await ctx.respond({
    content: 'The host is unlinked. Run `/setup start` to pair a machine again.',
  });
}

const HANDLERS: Record<string, (ctx: CommandContext, services: Services) => Promise<void>> = {
  status,
  start,
  reset,
};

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
    .addSubcommand((s) =>
      s.setName('reset').setDescription('Unlink the host machine from this Discord server'),
    )
    .toJSON(),
  level: () => 'admin',
  async execute(ctx, services) {
    const handler = HANDLERS[ctx.subcommand ?? ''];
    if (!handler) throw new Error(`unknown subcommand ${String(ctx.subcommand)}`);
    await handler(ctx, services);
  },
};
