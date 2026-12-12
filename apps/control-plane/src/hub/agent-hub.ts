import { randomUUID } from 'node:crypto';
import {
  CLOSE_REPLACED,
  type AgentMessage,
  type CommandRequest,
  type EventMessage,
  type ResultMessage,
  type ServerState,
} from '@craftctl/protocol';

/** The hub's view of one agent WebSocket. */
export interface AgentSink {
  send(text: string): void;
  close(code: number, reason: string): void;
}

export interface PlayersSnapshot {
  online: number;
  max: number;
  names: string[];
}

export class AgentOfflineError extends Error {
  constructor() {
    super('The server host is offline. Make sure the agent is running on it.');
    this.name = 'AgentOfflineError';
  }
}

export class AgentTimeoutError extends Error {
  constructor(what: string) {
    super(`The host did not answer in time (${what}).`);
    this.name = 'AgentTimeoutError';
  }
}

interface PendingRequest {
  resolve: (result: ResultMessage) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

interface StateWaiter {
  states: readonly ServerState[];
  resolve: (state: ServerState) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/** What the agent said about itself in hello. */
export interface AgentInfo {
  joinAddress?: string | undefined;
}

interface Session {
  sink: AgentSink;
  joinAddress: string | null;
  lastSeenMs: number;
  state: ServerState | null;
  players: PlayersSnapshot | null;
  pending: Map<string, PendingRequest>;
  waiters: Set<StateWaiter>;
}

export interface HubListeners {
  onState?: (hostId: string, state: ServerState) => void;
  onEvent?: (hostId: string, event: EventMessage) => void;
  onConnected?: (hostId: string) => void;
  onDisconnected?: (hostId: string) => void;
}

export interface AgentHubOptions extends HubListeners {
  now?: () => number;
  /** Close an agent's socket after this long without any message. */
  heartbeatTimeoutMs?: number;
}

/** Tracks connected agents and routes commands to them. */
export class AgentHub {
  private readonly sessions = new Map<string, Session>();
  private readonly now: () => number;
  private readonly heartbeatTimeoutMs: number;

  constructor(private readonly options: AgentHubOptions = {}) {
    this.now = options.now ?? Date.now;
    this.heartbeatTimeoutMs = options.heartbeatTimeoutMs ?? 60_000;
  }

  /** Register a freshly authenticated agent. Replaces (and closes) an older session. */
  connect(hostId: string, sink: AgentSink, info: AgentInfo = {}): void {
    const existing = this.sessions.get(hostId);
    if (existing) {
      this.drop(hostId, existing, new AgentOfflineError());
      existing.sink.close(CLOSE_REPLACED, 'replaced by a newer connection');
    }
    this.sessions.set(hostId, {
      sink,
      joinAddress: info.joinAddress ?? null,
      lastSeenMs: this.now(),
      state: null,
      players: null,
      pending: new Map(),
      waiters: new Set(),
    });
    this.options.onConnected?.(hostId);
  }

  /** The socket closed. Ignored when `sink` is no longer the host's current session. */
  disconnect(hostId: string, sink: AgentSink): void {
    const session = this.sessions.get(hostId);
    if (session?.sink !== sink) return;
    this.drop(hostId, session, new AgentOfflineError());
  }

  /** Close a host's connection, e.g. after it was re-paired. */
  kick(hostId: string, code: number, reason: string): void {
    const session = this.sessions.get(hostId);
    if (!session) return;
    this.drop(hostId, session, new AgentOfflineError());
    session.sink.close(code, reason);
  }

  isOnline(hostId: string): boolean {
    return this.sessions.has(hostId);
  }

  /** Last reported state, or null when offline or not reported yet. */
  getState(hostId: string): ServerState | null {
    return this.sessions.get(hostId)?.state ?? null;
  }

  /** The address the host's agent reported for players, or null if none/offline. */
  getJoinAddress(hostId: string): string | null {
    return this.sessions.get(hostId)?.joinAddress ?? null;
  }

  getPlayers(hostId: string): PlayersSnapshot | null {
    return this.sessions.get(hostId)?.players ?? null;
  }

  /** Handle a validated message from the agent. */
  receive(hostId: string, sink: AgentSink, message: AgentMessage): void {
    const session = this.sessions.get(hostId);
    if (session?.sink !== sink) return;
    session.lastSeenMs = this.now();

    switch (message.type) {
      case 'result': {
        const pending = session.pending.get(message.id);
        if (!pending) return;
        session.pending.delete(message.id);
        clearTimeout(pending.timer);
        pending.resolve(message);
        return;
      }
      case 'state':
        session.state = message.state;
        if (message.state !== 'ready') session.players = null;
        for (const waiter of session.waiters) {
          if (waiter.states.includes(message.state)) {
            session.waiters.delete(waiter);
            clearTimeout(waiter.timer);
            waiter.resolve(message.state);
          }
        }
        this.options.onState?.(hostId, message.state);
        return;
      case 'players':
        session.players = { online: message.online, max: message.max, names: message.names };
        return;
      case 'event':
        this.options.onEvent?.(hostId, message);
        return;
      case 'hello':
      case 'heartbeat':
        return;
    }
  }

  /** Send a command and wait for its result. Rejects when offline or on timeout. */
  request(hostId: string, command: CommandRequest, timeoutMs = 30_000): Promise<ResultMessage> {
    const session = this.sessions.get(hostId);
    if (!session) return Promise.reject(new AgentOfflineError());
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        session.pending.delete(id);
        reject(new AgentTimeoutError(command.type));
      }, timeoutMs);
      session.pending.set(id, { resolve, reject, timer });
      session.sink.send(JSON.stringify({ ...command, id }));
    });
  }

  /** Resolve when the host reports one of `states` (immediately if it already has). */
  waitForState(
    hostId: string,
    states: readonly ServerState[],
    timeoutMs: number,
  ): Promise<ServerState> {
    const session = this.sessions.get(hostId);
    if (!session) return Promise.reject(new AgentOfflineError());
    if (session.state && states.includes(session.state)) return Promise.resolve(session.state);
    return new Promise((resolve, reject) => {
      const waiter: StateWaiter = {
        states,
        resolve,
        reject,
        timer: setTimeout(() => {
          session.waiters.delete(waiter);
          reject(new AgentTimeoutError(`waiting for ${states.join(' or ')}`));
        }, timeoutMs),
      };
      session.waiters.add(waiter);
    });
  }

  /** Close agents that have been silent too long. Call periodically. */
  sweep(): void {
    const cutoff = this.now() - this.heartbeatTimeoutMs;
    for (const [hostId, session] of this.sessions) {
      if (session.lastSeenMs < cutoff) {
        this.drop(hostId, session, new AgentOfflineError());
        session.sink.close(1001, 'heartbeat timeout');
      }
    }
  }

  private drop(hostId: string, session: Session, error: Error): void {
    this.sessions.delete(hostId);
    for (const pending of session.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    for (const waiter of session.waiters) {
      clearTimeout(waiter.timer);
      waiter.reject(error);
    }
    session.pending.clear();
    session.waiters.clear();
    this.options.onDisconnected?.(hostId);
  }
}
