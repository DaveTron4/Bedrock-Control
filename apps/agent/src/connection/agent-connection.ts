import { randomUUID } from 'node:crypto';
import {
  CLOSE_REPLACED,
  CLOSE_UNAUTHORIZED,
  CLOSE_UNSUPPORTED_PROTOCOL,
  parseCommandMessage,
  PROTOCOL_VERSION,
  type AgentMessage,
  type CommandMessage,
} from '@craftctl/protocol';
import WebSocket, { type RawData } from 'ws';
import type { Outbound } from '../server/controller.js';
import { backoffDelay } from './backoff.js';

/** Close codes after which reconnecting cannot help. */
const FATAL_CLOSE_CODES = new Set([CLOSE_UNAUTHORIZED, CLOSE_UNSUPPORTED_PROTOCOL, CLOSE_REPLACED]);

export interface AgentConnectionOptions {
  /** e.g. ws://control-plane:8080/agent */
  url: string;
  token: string;
  agentVersion: string;
  capabilities?: string[];
  /** Sent in hello so Discord can show friends where to connect. */
  joinAddress?: string | undefined;
  onCommand: (command: CommandMessage) => Promise<string>;
  /** Called after each successful connect and hello. */
  onConnected?: () => void;
  /** The control plane refused this agent for good (bad token, old protocol, duplicate). */
  onFatal: (code: number, reason: string) => void;
  log?: (message: string) => void;
  heartbeatMs?: number;
  random?: () => number;
}

/** ws delivers frames as a Buffer, an ArrayBuffer or Buffer fragments. */
export function rawDataToString(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  if (Buffer.isBuffer(data)) return data.toString('utf8');
  return Buffer.from(data).toString('utf8');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The agent's single outbound WebSocket to the control plane. Reconnects with
 * backoff, sends heartbeats, and runs validated commands.
 */
export class AgentConnection {
  private socket: WebSocket | null = null;
  private attempt = 0;
  private stopped = false;
  private heartbeat: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private readonly log: (message: string) => void;

  constructor(private readonly options: AgentConnectionOptions) {
    this.log = options.log ?? (() => undefined);
  }

  get connected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  start(): void {
    this.stopped = false;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.clearHeartbeat();
    this.socket?.close(1000, 'agent shutting down');
    this.socket = null;
  }

  /** Send a report to the control plane. Dropped (returns false) while disconnected. */
  send(message: Outbound): boolean {
    return this.write({ ...message, id: randomUUID() });
  }

  private write(message: AgentMessage): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  private connect(): void {
    const socket = new WebSocket(this.options.url, {
      headers: { authorization: `Bearer ${this.options.token}` },
    });
    this.socket = socket;

    socket.on('open', () => {
      this.attempt = 0;
      this.log('Connected to the control plane');
      this.write({
        type: 'hello',
        id: randomUUID(),
        protocolVersion: PROTOCOL_VERSION,
        agentVersion: this.options.agentVersion,
        capabilities: this.options.capabilities ?? [],
        ...(this.options.joinAddress ? { joinAddress: this.options.joinAddress } : {}),
      });
      this.heartbeat = setInterval(() => {
        this.write({ type: 'heartbeat', id: randomUUID() });
      }, this.options.heartbeatMs ?? 20_000);
      this.options.onConnected?.();
    });

    socket.on('message', (data) => {
      void this.onMessage(rawDataToString(data));
    });

    socket.on('error', (error) => {
      this.log(`Connection error: ${error.message}`);
    });

    socket.on('close', (code, reasonBuffer) => {
      if (socket !== this.socket) return;
      this.clearHeartbeat();
      this.socket = null;
      const reason = reasonBuffer.toString('utf8');
      if (this.stopped) return;
      if (FATAL_CLOSE_CODES.has(code)) {
        this.stopped = true;
        this.options.onFatal(code, reason);
        return;
      }
      const delay = backoffDelay(this.attempt++, this.options.random);
      this.log(`Disconnected (${code}); reconnecting in ${Math.round(delay / 1000)} s`);
      this.reconnectTimer = setTimeout(() => {
        this.connect();
      }, delay);
    });
  }

  private async onMessage(raw: string): Promise<void> {
    const parsed = parseCommandMessage(raw);
    if (!parsed.ok) {
      this.log(`Ignoring invalid command: ${parsed.error}`);
      return;
    }
    const command = parsed.message;
    try {
      const output = await this.options.onCommand(command);
      this.write({ type: 'result', id: command.id, ok: true, output });
    } catch (error) {
      this.write({ type: 'result', id: command.id, ok: false, error: errorMessage(error) });
    }
  }

  private clearHeartbeat(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }
}
