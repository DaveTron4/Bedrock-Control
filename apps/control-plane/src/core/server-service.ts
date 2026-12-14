import type { ServerConfig } from '@craftctl/config';
import type { AgentStatus, Repository, ServerRecord } from '@craftctl/db';
import { CLOSE_UNAUTHORIZED, type ServerState } from '@craftctl/protocol';
import type { AgentHub, PlayersSnapshot } from '../hub/agent-hub.js';
import { DISCORD_FIELD_LIMIT, findBlockedCommand, truncate } from './blocklist.js';
import { UserError } from './errors.js';

/** Outcome of a config change, for the reply. */
export type ConfigChangeOutcome =
  /** Saved; the host is offline and gets it when it reconnects. */
  | 'saved'
  /** Delivered to the host; takes effect on the next start. */
  | 'applied'
  /** Delivered, and the running server must restart to use it. */
  | 'restart_required';

export interface ServerStatus {
  server: ServerRecord | null;
  online: boolean;
  state: ServerState | null;
  players: PlayersSnapshot | null;
  /** Address the host's agent reported for players (null: use the default). */
  joinAddress: string | null;
  agent: AgentStatus | null;
  pendingChanges: boolean;
}

export interface ServerServiceOptions {
  repo: Repository;
  hub: AgentHub;
  log?: (message: string) => void;
  /** Timeouts, overridable in tests. */
  startTimeoutMs?: number;
  stopTimeoutMs?: number;
}

/** Long operations: a first start downloads Minecraft; a stop includes a backup. */
const START_COMMAND_TIMEOUT_MS = 5 * 60_000;
const STOP_COMMAND_TIMEOUT_MS = 10 * 60_000;
const READY_TIMEOUT_MS = 15 * 60_000;

/** The control plane's server operations, shared by the slash commands. */
export class ServerService {
  private readonly log: (message: string) => void;

  constructor(private readonly options: ServerServiceOptions) {
    this.log = options.log ?? (() => undefined);
  }

  private get repo() {
    return this.options.repo;
  }

  private get hub() {
    return this.options.hub;
  }

  async status(guildId: string): Promise<ServerStatus> {
    const server = await this.repo.getServer(guildId);
    const hostId = server?.hostId ?? null;
    const online = hostId !== null && this.hub.isOnline(hostId);
    return {
      server,
      online,
      state: online ? this.hub.getState(hostId) : null,
      players: online ? this.hub.getPlayers(hostId) : null,
      joinAddress: online ? this.hub.getJoinAddress(hostId) : null,
      agent: await this.repo.getAgentStatus(guildId),
      pendingChanges: server !== null && server.appliedVersion < server.configVersion,
    };
  }

  /** The guild's server, which must exist. */
  async requireServer(guildId: string): Promise<ServerRecord> {
    const server = await this.repo.getServer(guildId);
    if (!server)
      throw new UserError(
        'This Discord server has no Minecraft server yet. An admin can run `/setup start`.',
      );
    return server;
  }

  /** The guild's server with a connected host. */
  async requireOnline(guildId: string): Promise<ServerRecord & { hostId: string }> {
    const server = await this.requireServer(guildId);
    const { hostId } = server;
    if (hostId === null) {
      throw new UserError(
        'No host is paired yet. Run `/setup start` and start the agent with the pairing code.',
      );
    }
    if (!this.hub.isOnline(hostId)) {
      throw new UserError(
        'The host is offline. Make sure the agent is running on it (`docker compose up -d agent`).',
      );
    }
    return { ...server, hostId };
  }

  /** Send the stored config to a host that just connected. */
  async syncHost(hostId: string): Promise<void> {
    const server = await this.repo.getServerByHost(hostId);
    if (!server) return;
    await this.pushConfig({ ...server, hostId });
  }

  /**
   * Unlink the guild's host and disconnect its agent. The server keeps its
   * config. Returns false when nothing was paired.
   */
  async unpair(guildId: string, actorId: string): Promise<boolean> {
    const hostId = await this.repo.unpairHost(guildId);
    if (hostId === null) return false;
    this.hub.kick(hostId, CLOSE_UNAUTHORIZED, 'host was unpaired');
    await this.repo.audit({ guildId, actorId, action: 'setup.reset', ok: true });
    this.log(`Unpaired host ${hostId} for guild ${guildId}`);
    return true;
  }

  async start(guildId: string, actorId: string): Promise<{ hostId: string; output: string }> {
    const server = await this.requireOnline(guildId);
    if (server.appliedVersion < server.configVersion) await this.pushConfig(server);
    const output = await this.run(server.hostId, { type: 'start' }, START_COMMAND_TIMEOUT_MS);
    await this.repo.audit({ guildId, actorId, action: 'server.start', ok: true });
    return { hostId: server.hostId, output };
  }

  /** The address the host reported for players, or null when it reported none. */
  joinAddress(hostId: string): string | null {
    return this.hub.getJoinAddress(hostId);
  }

  /** Wait until a start finishes: 'ready', or 'stopped' if it crashed. */
  waitForStartOutcome(hostId: string): Promise<ServerState> {
    return this.hub.waitForState(
      hostId,
      ['ready', 'stopped'],
      this.options.startTimeoutMs ?? READY_TIMEOUT_MS,
    );
  }

  async stop(guildId: string, actorId: string, warnSeconds = 30): Promise<string> {
    const server = await this.requireOnline(guildId);
    const output = await this.run(
      server.hostId,
      { type: 'stop', warnSeconds },
      this.options.stopTimeoutMs ?? STOP_COMMAND_TIMEOUT_MS,
    );
    await this.repo.audit({ guildId, actorId, action: 'server.stop', ok: true });
    return output;
  }

  async restart(guildId: string, actorId: string): Promise<{ hostId: string; output: string }> {
    const server = await this.requireOnline(guildId);
    if (server.appliedVersion < server.configVersion) await this.pushConfig(server);
    const output = await this.run(
      server.hostId,
      { type: 'restart' },
      this.options.stopTimeoutMs ?? STOP_COMMAND_TIMEOUT_MS,
    );
    await this.repo.audit({ guildId, actorId, action: 'server.restart', ok: true });
    return { hostId: server.hostId, output };
  }

  /** Run a console command (admin). Blocked commands are refused and audited. */
  async console(guildId: string, actorId: string, command: string): Promise<string> {
    const blocked = findBlockedCommand(command);
    if (blocked) {
      await this.repo.audit({
        guildId,
        actorId,
        action: 'server.command',
        detail: { command },
        ok: false,
      });
      throw new UserError(
        `\`${blocked}\` can't be run from Discord. Use \`/server stop\` or the \`/players\` commands instead.`,
      );
    }
    const server = await this.requireOnline(guildId);
    const output = await this.run(server.hostId, { type: 'rcon', command });
    await this.repo.audit({
      guildId,
      actorId,
      action: 'server.command',
      detail: { command },
      ok: true,
    });
    return truncate(output || '(no output)', DISCORD_FIELD_LIMIT);
  }

  async logs(guildId: string, lines: number): Promise<string> {
    const server = await this.requireOnline(guildId);
    return this.run(server.hostId, { type: 'logs_tail', lines });
  }

  /**
   * Change the config and deliver it to the host if it is online. The change
   * function may throw a UserError; invalid results throw a ZodError.
   */
  async updateConfig(
    guildId: string,
    actorId: string,
    action: string,
    change: (config: ServerConfig) => ServerConfig,
  ): Promise<{ server: ServerRecord; outcome: ConfigChangeOutcome }> {
    await this.requireServer(guildId);
    const server = await this.repo.updateConfig(guildId, change);
    await this.repo.audit({ guildId, actorId, action, ok: true });
    const { hostId } = server;
    if (hostId === null || !this.hub.isOnline(hostId)) return { server, outcome: 'saved' };
    try {
      return { server, outcome: await this.pushConfig({ ...server, hostId }) };
    } catch (error) {
      // Saved either way; the host gets it on its next connect or start
      this.log(`Could not deliver config to ${hostId}: ${String(error)}`);
      return { server, outcome: 'saved' };
    }
  }

  /** Run a console command only if the server is up; used for live whitelist edits. */
  async runIfReady(guildId: string, command: string): Promise<boolean> {
    const server = await this.repo.getServer(guildId);
    const hostId = server?.hostId ?? null;
    if (hostId === null || this.hub.getState(hostId) !== 'ready') return false;
    try {
      await this.run(hostId, { type: 'rcon', command });
      return true;
    } catch (error) {
      this.log(`Live command failed on ${hostId}: ${String(error)}`);
      return false;
    }
  }

  private async pushConfig(
    server: ServerRecord & { hostId: string },
  ): Promise<ConfigChangeOutcome> {
    const output = await this.run(server.hostId, {
      type: 'apply_config',
      configVersion: server.configVersion,
      config: server.config,
      eulaAccepted: server.eulaAccepted,
    });
    await this.repo.markConfigApplied(server.id, server.configVersion);
    return output === 'restart_required' ? 'restart_required' : 'applied';
  }

  private async run(
    hostId: string,
    command: Parameters<AgentHub['request']>[1],
    timeoutMs?: number,
  ): Promise<string> {
    const result = await this.hub.request(hostId, command, timeoutMs);
    if (!result.ok) throw new UserError(result.error ?? 'The host reported an error.');
    return result.output ?? '';
  }
}
