import type { MemberInfo } from '../core/permissions.js';

/** A Discord embed, as plain data (compatible with discord.js APIEmbed). */
export interface Embed {
  title?: string;
  description?: string;
  color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
}

export interface Reply {
  content?: string;
  embeds?: Embed[];
  /** Only the invoking user sees it. Only honoured on the first response. */
  ephemeral?: boolean;
  files?: { name: string; data: Buffer }[];
}

export interface CommandOptions {
  getString(name: string): string | null;
  getInteger(name: string): number | null;
  getBoolean(name: string): boolean | null;
  getRoleId(name: string): string | null;
  getChannelId(name: string): string | null;
}

/**
 * Everything a slash command handler may use. Handlers never see the raw
 * discord.js interaction, so they can be tested with the fake from
 * @craftctl/test-utils.
 */
export interface CommandContext {
  readonly guildId: string;
  readonly channelId: string;
  readonly userId: string;
  readonly member: MemberInfo;
  readonly commandName: string;
  readonly subcommandGroup: string | null;
  readonly subcommand: string | null;
  readonly options: CommandOptions;
  /** Acknowledge now and answer later (needed for anything slower than 3 seconds). */
  defer(options?: { ephemeral?: boolean }): Promise<void>;
  /** Send the reply, or replace it if one was already sent or deferred. */
  respond(reply: Reply): Promise<void>;
  /** Send an additional message. */
  followUp(reply: Reply): Promise<void>;
  /**
   * Show the prompt with Confirm/Cancel buttons and wait for the user's click.
   * Resolves false on cancel or after a timeout. Counts as the first response.
   */
  confirm(prompt: Reply & { confirmLabel: string }): Promise<boolean>;
}

/** Colours used across replies. */
export const COLORS = {
  ok: 0x3ba55c,
  info: 0x5865f2,
  warn: 0xfaa61a,
  error: 0xed4245,
} as const;
