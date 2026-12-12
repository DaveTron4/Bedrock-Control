/**
 * A fake of the control plane's CommandContext for unit-testing slash command
 * handlers without Discord. It is structurally compatible with the real
 * interface (this package can't import from the app, which depends on it).
 */

export interface FakeEmbed {
  title?: string;
  description?: string;
  color?: number;
  fields?: readonly { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
}

export interface FakeReply {
  content?: string;
  embeds?: readonly FakeEmbed[];
  ephemeral?: boolean;
  files?: readonly { name: string; data: Buffer }[];
}

export type FakeOptionValue = string | number | boolean | null;

export interface FakeContextInit {
  guildId?: string;
  channelId?: string;
  userId?: string;
  roleIds?: string[];
  /** Whether the member has Discord's Manage Server permission (always admin). */
  manageGuild?: boolean;
  commandName?: string;
  subcommandGroup?: string | null;
  subcommand?: string | null;
  options?: Record<string, FakeOptionValue>;
  /** What the user clicks when a handler asks for confirmation. Defaults to confirm. */
  confirm?: boolean;
}

function textOf(reply: FakeReply): string {
  const parts = [reply.content ?? ''];
  for (const embed of reply.embeds ?? []) {
    parts.push(embed.title ?? '', embed.description ?? '', embed.footer?.text ?? '');
    for (const field of embed.fields ?? []) parts.push(field.name, field.value);
  }
  return parts.filter((part) => part !== '').join('\n');
}

export function createFakeCommandContext(init: FakeContextInit = {}) {
  const options = init.options ?? {};
  const responses: FakeReply[] = [];
  const followUps: FakeReply[] = [];
  const prompts: (FakeReply & { confirmLabel: string })[] = [];
  let deferred: { ephemeral: boolean } | null = null;

  const option = (name: string): FakeOptionValue => options[name] ?? null;

  return {
    guildId: init.guildId ?? 'guild-1',
    channelId: init.channelId ?? 'channel-1',
    userId: init.userId ?? 'user-1',
    member: { roleIds: init.roleIds ?? [], hasManageGuild: init.manageGuild ?? false },
    commandName: init.commandName ?? 'test',
    subcommandGroup: init.subcommandGroup ?? null,
    subcommand: init.subcommand ?? null,
    options: {
      getString: (name: string) => {
        const value = option(name);
        return typeof value === 'string' ? value : null;
      },
      getInteger: (name: string) => {
        const value = option(name);
        return typeof value === 'number' ? value : null;
      },
      getBoolean: (name: string) => {
        const value = option(name);
        return typeof value === 'boolean' ? value : null;
      },
      getRoleId: (name: string) => {
        const value = option(name);
        return typeof value === 'string' ? value : null;
      },
      getChannelId: (name: string) => {
        const value = option(name);
        return typeof value === 'string' ? value : null;
      },
    },
    defer(opts?: { ephemeral?: boolean }): Promise<void> {
      deferred = { ephemeral: opts?.ephemeral ?? false };
      return Promise.resolve();
    },
    respond(reply: FakeReply): Promise<void> {
      responses.push(reply);
      return Promise.resolve();
    },
    followUp(reply: FakeReply): Promise<void> {
      followUps.push(reply);
      return Promise.resolve();
    },
    confirm(prompt: FakeReply & { confirmLabel: string }): Promise<boolean> {
      prompts.push(prompt);
      return Promise.resolve(init.confirm ?? true);
    },

    // ── Test inspection ──
    responses,
    followUps,
    prompts,
    get deferred() {
      return deferred;
    },
    /** The latest response (what the user sees now). */
    get last(): FakeReply | undefined {
      return responses.at(-1);
    },
    /** All text of the latest response, including embed titles and fields. */
    lastText(): string {
      const last = responses.at(-1);
      return last ? textOf(last) : '';
    },
    /** All text the user was shown, in order. */
    allText(): string {
      return [...prompts, ...responses, ...followUps].map(textOf).join('\n');
    },
  };
}

export type FakeCommandContext = ReturnType<typeof createFakeCommandContext>;
