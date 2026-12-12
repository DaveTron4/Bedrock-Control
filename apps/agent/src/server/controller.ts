import { parseServerConfig, type ServerConfig } from '@craftctl/config';
import type { CommandMessage, EventKind, ServerState } from '@craftctl/protocol';
import type { BackupResult } from '../backup/backup.js';
import { buildContainerSpec, type MinecraftContainerOptions } from '../docker/minecraft.js';
import type { ContainerRuntime } from '../docker/runtime.js';
import { IdleTimer } from '../idle/idle-timer.js';
import { runRcon, type RconConnector } from '../rcon/client.js';
import { parseListResponse, type PlayerInfo } from '../rcon/list.js';
import type { StateStore } from '../state/state-store.js';

/** Messages the controller reports to the control plane (the connection adds ids). */
export type Outbound =
  | { type: 'state'; state: ServerState }
  | { type: 'players'; online: number; max: number; names: string[] }
  | { type: 'event'; kind: EventKind; message: string };

/** Output of `apply_config`, read by the control plane. */
export const APPLY_RESULT = {
  applied: 'applied',
  restartRequired: 'restart_required',
  stale: 'stale',
} as const;

export class BusyError extends Error {
  constructor(state: ServerState) {
    super(`The server is ${state.replace('_', ' ')}. Try again in a moment.`);
    this.name = 'BusyError';
  }
}

export interface ControllerOptions {
  runtime: ContainerRuntime;
  rcon: RconConnector;
  store: StateStore;
  container: Omit<MinecraftContainerOptions, 'rconPassword'>;
  backup: () => Promise<BackupResult | null>;
  emit: (message: Outbound) => void;
  log?: (message: string) => void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** How long a first start may take (downloading the server jar and mods). */
  readyTimeoutMs?: number;
  readyPollMs?: number;
  /** Seconds Docker waits for Minecraft to exit before killing it. */
  stopTimeoutSeconds?: number;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

function formatBytes(bytes: number): string {
  return bytes >= 1024 ** 2
    ? `${(bytes / 1024 ** 2).toFixed(1)} MB`
    : `${Math.ceil(bytes / 1024)} KB`;
}

/**
 * Owns the Minecraft server lifecycle on this host:
 * stopped → starting → ready → stopping → backing_up → stopped.
 *
 * Every state check happens synchronously before the first await, so two
 * overlapping commands can never both start a transition.
 */
export class ServerController {
  private current: ServerState = 'stopped';
  private idle: IdleTimer | null = null;
  private lastPlayers: string | null = null;
  /** Env of the running container, to tell whether a config change needs a restart. */
  private runningEnv: string | null = null;
  private readyTask: Promise<void> = Promise.resolve();

  private readonly log: (message: string) => void;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly readyTimeoutMs: number;
  private readonly readyPollMs: number;
  private readonly stopTimeoutSeconds: number;

  constructor(private readonly options: ControllerOptions) {
    this.log = options.log ?? (() => undefined);
    this.sleep = options.sleep ?? defaultSleep;
    this.now = options.now ?? Date.now;
    this.readyTimeoutMs = options.readyTimeoutMs ?? 10 * 60_000;
    this.readyPollMs = options.readyPollMs ?? 5000;
    this.stopTimeoutSeconds = options.stopTimeoutSeconds ?? 60;
  }

  get state(): ServerState {
    return this.current;
  }

  /** Resolves once the current start attempt has become ready or given up. For tests. */
  whenSettled(): Promise<void> {
    return this.readyTask;
  }

  /** Dispatch a command from the control plane. Resolves to the result's output text. */
  async handle(command: CommandMessage): Promise<string> {
    switch (command.type) {
      case 'start':
        return this.start();
      case 'stop':
        return this.stop(command.warnSeconds);
      case 'restart':
        return this.restart();
      case 'backup':
        return this.backup();
      case 'rcon':
        return this.rcon(command.command);
      case 'logs_tail':
        return this.options.runtime.logsTail(this.options.container.name, command.lines);
      case 'apply_config':
        return this.applyConfig(command.configVersion, command.config, command.eulaAccepted);
    }
  }

  /** On agent boot: pick up a server that is still running from before. */
  async recover(): Promise<void> {
    if (await this.options.runtime.isRunning(this.options.container.name)) {
      this.log('Minecraft container is already running; waiting for it to answer RCON');
      this.setState('starting');
      this.readyTask = this.waitForReady();
    } else {
      this.emitState();
    }
  }

  /** Re-send the current state, e.g. after reconnecting to the control plane. */
  emitState(): void {
    this.options.emit({ type: 'state', state: this.current });
  }

  async start(): Promise<string> {
    if (this.current === 'ready') return 'The server is already running.';
    if (this.current !== 'stopped') throw new BusyError(this.current);

    const { config, eulaAccepted, rconPassword } = this.options.store.get();
    if (!config) throw new Error('No configuration received from the control plane yet.');
    const spec = buildContainerSpec(config, eulaAccepted, {
      ...this.options.container,
      rconPassword,
    });

    this.setState('starting');
    try {
      this.log(`Pulling ${spec.image}`);
      await this.options.runtime.pullImage(spec.image);
      await this.options.runtime.recreate(spec);
      await this.options.runtime.start(spec.name);
    } catch (error) {
      this.setState('stopped');
      throw error;
    }
    this.runningEnv = JSON.stringify(spec.env);
    this.readyTask = this.waitForReady();
    return 'Starting. The first start downloads Minecraft and can take a few minutes.';
  }

  async stop(warnSeconds: number): Promise<string> {
    if (this.current === 'stopped') return 'The server is already stopped.';
    if (this.current === 'stopping' || this.current === 'backing_up') {
      throw new BusyError(this.current);
    }
    const wasReady = this.current === 'ready';
    this.setState('stopping');

    if (wasReady) {
      if (warnSeconds > 0) {
        await this.tryRcon(`say The server is stopping in ${warnSeconds} seconds.`);
        await this.sleep(warnSeconds * 1000);
      }
      await this.tryRcon('save-all flush');
    }

    try {
      await this.options.runtime.stop(this.options.container.name, this.stopTimeoutSeconds);
    } catch (error) {
      const running = await this.options.runtime.isRunning(this.options.container.name);
      this.setState(running ? 'ready' : 'stopped');
      throw error;
    }
    this.runningEnv = null;

    this.setState('backing_up');
    const backupNote = await this.runBackup();
    this.setState('stopped');
    return `Stopped. ${backupNote}`;
  }

  async restart(): Promise<string> {
    if (this.current !== 'stopped') await this.stop(10);
    return this.start();
  }

  async backup(): Promise<string> {
    if (this.current === 'stopped') return this.runBackup();
    if (this.current !== 'ready') throw new BusyError(this.current);
    // Pause autosave so the files don't change while they are archived
    await this.tryRcon('save-off');
    await this.tryRcon('save-all flush');
    try {
      return await this.runBackup();
    } finally {
      await this.tryRcon('save-on');
    }
  }

  async rcon(command: string): Promise<string> {
    if (this.current !== 'ready') throw new Error('The server is not running.');
    return runRcon(this.options.rcon, command);
  }

  /**
   * Store a new config. It takes effect on the next start; the output says
   * whether the running server needs a restart for it.
   */
  async applyConfig(version: number, raw: unknown, eulaAccepted: boolean): Promise<string> {
    const config = parseServerConfig(raw);
    const stored = this.options.store.get();
    if (version < stored.configVersion) return APPLY_RESULT.stale;

    await this.options.store.update({ config, configVersion: version, eulaAccepted });
    if (this.current === 'ready' && config.idleTimeoutMinutes !== this.idle?.timeoutMinutes) {
      this.idle = this.makeIdleTimer(config);
    }
    if (this.runningEnv === null) return APPLY_RESULT.applied;

    const spec = buildContainerSpec(config, eulaAccepted, {
      ...this.options.container,
      rconPassword: stored.rconPassword,
    });
    return JSON.stringify(spec.env) === this.runningEnv
      ? APPLY_RESULT.applied
      : APPLY_RESULT.restartRequired;
  }

  /**
   * One player-poll cycle: detect crashes, report players, and run idle
   * shutdown. Called every 30 seconds by the agent.
   */
  async poll(): Promise<void> {
    if (this.current !== 'ready') return;
    if (!(await this.options.runtime.isRunning(this.options.container.name))) {
      this.handleCrash('The Minecraft server stopped unexpectedly. Use /server logs to see why.');
      return;
    }

    const players = await this.fetchPlayers();
    if (players) {
      const key = `${players.online}/${players.max}:${players.names.join(',')}`;
      if (key !== this.lastPlayers) {
        this.lastPlayers = key;
        this.options.emit({ type: 'players', ...players });
      }
    }

    // The state can change while RCON was busy (a manual stop, say)
    if (!this.isIn('ready') || !this.idle) return;
    const action = this.idle.observe(players ? players.online : null, this.now());
    if (action.type === 'warn') {
      const message = `Nobody is online. The server stops in ${action.minutesLeft} minutes.`;
      await this.tryRcon(`say ${message}`);
      this.options.emit({ type: 'event', kind: 'idle_warning', message });
    } else if (action.type === 'stop') {
      this.options.emit({
        type: 'event',
        kind: 'idle_stop',
        message: `Stopped the server after ${action.idleMinutes} minutes with nobody online.`,
      });
      await this.stop(0);
    }
  }

  private async fetchPlayers(): Promise<PlayerInfo | null> {
    try {
      return parseListResponse(await runRcon(this.options.rcon, 'list'));
    } catch (error) {
      this.log(`Player poll failed: ${String(error)}`);
      return null;
    }
  }

  private async waitForReady(): Promise<void> {
    const deadline = this.now() + this.readyTimeoutMs;
    const name = this.options.container.name;
    while (this.current === 'starting') {
      try {
        if (!(await this.options.runtime.isRunning(name))) {
          this.handleCrash(
            'The Minecraft server exited while starting. Use /server logs to see why.',
          );
          return;
        }
        await runRcon(this.options.rcon, 'list');
        if (!this.isIn('starting')) return;
        const { config } = this.options.store.get();
        this.idle = config ? this.makeIdleTimer(config) : null;
        this.lastPlayers = null;
        this.setState('ready');
        return;
      } catch {
        // Not answering yet: Minecraft is still downloading or loading the world
      }
      if (this.now() >= deadline) {
        this.handleCrash(
          'The server did not finish starting in time. Use /server logs to see why.',
        );
        await this.options.runtime.stop(name, this.stopTimeoutSeconds).catch(() => undefined);
        return;
      }
      await this.sleep(this.readyPollMs);
    }
  }

  private handleCrash(message: string): void {
    this.runningEnv = null;
    this.idle = null;
    this.setState('stopped');
    this.options.emit({ type: 'event', kind: 'crashed', message });
  }

  private makeIdleTimer(config: ServerConfig): IdleTimer {
    const timeoutMinutes = config.idleTimeoutMinutes;
    return new IdleTimer({
      timeoutMinutes,
      warnBeforeMinutes: Math.min(5, Math.floor(timeoutMinutes / 2)),
    });
  }

  private async runBackup(): Promise<string> {
    try {
      const result = await this.options.backup();
      if (!result) return 'No world to back up yet.';
      return `Backup saved (${formatBytes(result.bytes)}).`;
    } catch (error) {
      this.log(`Backup failed: ${String(error)}`);
      return 'The backup failed; check the agent logs.';
    }
  }

  private async tryRcon(command: string): Promise<void> {
    try {
      await runRcon(this.options.rcon, command);
    } catch (error) {
      this.log(`RCON "${command}" failed: ${String(error)}`);
    }
  }

  /** Re-reads the state after an await (TypeScript would keep the earlier narrowing). */
  private isIn(state: ServerState): boolean {
    return this.current === state;
  }

  private setState(state: ServerState): void {
    if (state === this.current) return;
    this.current = state;
    this.log(`State: ${state}`);
    this.emitState();
  }
}
