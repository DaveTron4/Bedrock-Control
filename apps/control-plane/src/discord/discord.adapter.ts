// Thin adapter between discord.js and our CommandContext. It needs a live
// Discord connection, so *.adapter.ts files are excluded from coverage; all
// command logic lives in the handlers, which are tested with a fake context.
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  ComponentType,
  Events,
  GatewayIntentBits,
  MessageFlags,
  PermissionFlagsBits,
  REST,
  Routes,
  type ChatInputCommandInteraction,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js';
import type { Notifier } from '../core/notifications.js';
import type { CommandContext, Reply } from './context.js';
import type { CommandRegistry, Services } from './registry.js';

const CONFIRM_TIMEOUT_MS = 60_000;

/** Fields shared by reply, editReply and followUp. Edits replace everything, buttons included. */
function editPayload(reply: Reply) {
  return {
    content: reply.content ?? '',
    embeds: reply.embeds ?? [],
    files: (reply.files ?? []).map((f) => new AttachmentBuilder(f.data, { name: f.name })),
    components: [] as ActionRowBuilder<ButtonBuilder>[],
  };
}

function roleIdsOf(interaction: ChatInputCommandInteraction<'cached' | 'raw'>): string[] {
  const roles = interaction.member.roles;
  return Array.isArray(roles) ? roles : [...roles.cache.keys()];
}

export function contextFromInteraction(
  interaction: ChatInputCommandInteraction<'cached' | 'raw'>,
): CommandContext {
  const respond = async (reply: Reply) => {
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(editPayload(reply));
    } else {
      await interaction.reply({
        ...editPayload(reply),
        ...(reply.ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
      });
    }
  };

  return {
    guildId: interaction.guildId,
    channelId: interaction.channelId,
    userId: interaction.user.id,
    member: {
      roleIds: roleIdsOf(interaction),
      hasManageGuild: interaction.memberPermissions.has(PermissionFlagsBits.ManageGuild),
    },
    commandName: interaction.commandName,
    subcommandGroup: interaction.options.getSubcommandGroup(false),
    subcommand: interaction.options.getSubcommand(false),
    options: {
      getString: (name) => interaction.options.getString(name),
      getInteger: (name) => interaction.options.getInteger(name),
      getBoolean: (name) => interaction.options.getBoolean(name),
      getRoleId: (name) => interaction.options.getRole(name)?.id ?? null,
      getChannelId: (name) => interaction.options.getChannel(name)?.id ?? null,
    },
    async defer(opts) {
      await interaction.deferReply(opts?.ephemeral ? { flags: MessageFlags.Ephemeral } : {});
    },
    respond,
    async followUp(reply) {
      await interaction.followUp({
        ...editPayload(reply),
        ...(reply.ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
      });
    },
    async confirm(prompt) {
      const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setCustomId('confirm')
          .setLabel(prompt.confirmLabel)
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId('cancel')
          .setLabel('Cancel')
          .setStyle(ButtonStyle.Secondary),
      );
      await interaction.reply({
        ...editPayload(prompt),
        components: [row],
        ...(prompt.ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
      });
      const message = await interaction.fetchReply();
      try {
        const click = await message.awaitMessageComponent({
          componentType: ComponentType.Button,
          filter: (i) => i.user.id === interaction.user.id,
          time: CONFIRM_TIMEOUT_MS,
        });
        await click.deferUpdate();
        return click.customId === 'confirm';
      } catch {
        return false; // timed out
      }
    },
  };
}

/** Register slash commands: in one guild (instant) or globally (can take up to an hour). */
export async function registerCommands(options: {
  token: string;
  clientId: string;
  guildId: string | undefined;
  commands: RESTPostAPIChatInputApplicationCommandsJSONBody[];
}): Promise<void> {
  const rest = new REST().setToken(options.token);
  const route = options.guildId
    ? Routes.applicationGuildCommands(options.clientId, options.guildId)
    : Routes.applicationCommands(options.clientId);
  await rest.put(route, { body: options.commands });
}

/** Remove the guild-only copies of our commands (left over from a dev guild). */
export async function clearGuildCommands(options: {
  token: string;
  clientId: string;
  guildId: string;
}): Promise<void> {
  const rest = new REST().setToken(options.token);
  await rest.put(Routes.applicationGuildCommands(options.clientId, options.guildId), { body: [] });
}

export async function startDiscordBot(options: {
  token: string;
  registry: CommandRegistry;
  services: Services;
  log: (message: string, error?: unknown) => void;
}): Promise<{ client: Client; notifier: Notifier }> {
  const { registry, services, log } = options;
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  client.on(Events.InteractionCreate, (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    if (!interaction.inGuild()) {
      interaction
        .reply({ content: 'Use these commands in a server.', flags: MessageFlags.Ephemeral })
        .catch((error: unknown) => {
          log('Reply failed', error);
        });
      return;
    }
    registry.dispatch(contextFromInteraction(interaction), services).catch((error: unknown) => {
      log(`/${interaction.commandName} could not reply`, error);
    });
  });

  client.once(Events.ClientReady, (ready) => {
    log(`Discord bot logged in as ${ready.user.tag}`);
  });

  await client.login(options.token);

  const notifier: Notifier = {
    async notify(channelId, text) {
      const channel = await client.channels.fetch(channelId);
      if (channel?.isSendable())
        await channel.send({ content: text, allowedMentions: { parse: [] } });
    },
  };
  return { client, notifier };
}
