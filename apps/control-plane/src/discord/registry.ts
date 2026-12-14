import type { Repository } from '@craftctl/db';
import type { RESTPostAPIChatInputApplicationCommandsJSONBody } from 'discord.js';
import { ZodError } from 'zod';
import { UserError } from '../core/errors.js';
import { hasLevel, resolveLevel, type PermissionLevel } from '../core/permissions.js';
import type { ServerService } from '../core/server-service.js';
import { AgentOfflineError, AgentTimeoutError } from '../hub/agent-hub.js';
import { COLORS, type CommandContext } from './context.js';

/** What command handlers can use besides the context. */
export interface Services {
  repo: Repository;
  servers: ServerService;
  /** URL the agent uses to reach the control plane, shown in /setup instructions. */
  agentControlPlaneUrl: string;
  /** Fallback address players type into Minecraft, used when the host's agent reports none. */
  connectAddress: string;
  /** Agent image written into the compose file /setup start hands out. */
  agentImage: string;
}

export interface CommandDefinition {
  name: string;
  /** Registration JSON, built with discord.js's SlashCommandBuilder. */
  data: RESTPostAPIChatInputApplicationCommandsJSONBody;
  /** The level needed for this invocation (it may depend on the subcommand). */
  level(ctx: CommandContext): PermissionLevel;
  execute(ctx: CommandContext, services: Services): Promise<void>;
}

/** Map an error to the message the user sees; null means "unexpected". */
export function userMessage(error: unknown): string | null {
  if (error instanceof UserError) return error.message;
  if (error instanceof AgentOfflineError) return error.message;
  if (error instanceof AgentTimeoutError) return error.message;
  if (error instanceof ZodError) {
    return `That value isn't allowed: ${error.issues.map((i) => i.message).join('; ')}`;
  }
  return null;
}

export class CommandRegistry {
  private readonly commands = new Map<string, CommandDefinition>();

  constructor(
    definitions: readonly CommandDefinition[],
    private readonly log: (message: string, error?: unknown) => void = () => undefined,
  ) {
    for (const definition of definitions) this.commands.set(definition.name, definition);
  }

  /** JSON for Discord's command registration endpoint. */
  toJSON(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
    return [...this.commands.values()].map((c) => c.data);
  }

  async dispatch(ctx: CommandContext, services: Services): Promise<void> {
    const command = this.commands.get(ctx.commandName);
    if (!command) {
      await ctx.respond({ content: 'Unknown command.', ephemeral: true });
      return;
    }

    const required = command.level(ctx);
    if (required !== 'player') {
      const actual = resolveLevel(ctx.member, await services.repo.getRoleLevels(ctx.guildId));
      if (!hasLevel(actual, required)) {
        await ctx.respond({
          content: `You need the **${required}** level for this. An admin can grant it with \`/permissions set\`.`,
          ephemeral: true,
        });
        return;
      }
    }

    try {
      await command.execute(ctx, services);
    } catch (error) {
      const message = userMessage(error);
      if (message === null) this.log(`/${ctx.commandName} failed`, error);
      await ctx.respond({
        embeds: [
          {
            color: COLORS.error,
            description: message ?? 'Something went wrong. The error was logged.',
          },
        ],
        ephemeral: true,
      });
    }
  }
}
