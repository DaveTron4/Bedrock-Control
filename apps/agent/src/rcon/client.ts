import { connect, type Socket } from 'node:net';

const AUTH = 3;
const EXEC_COMMAND = 2;

export interface RconOptions {
  host: string;
  port: number;
  password: string;
  /** Applies to connecting, authenticating and each command. */
  timeoutMs?: number;
}

/** Something that can run a console command on the Minecraft server. */
export interface Rcon {
  send(command: string): Promise<string>;
  close(): void;
}

export type RconConnector = () => Promise<Rcon>;

export class RconError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RconError';
  }
}

function encode(id: number, type: number, body: string): Buffer {
  const bodyBytes = Buffer.from(body, 'utf8');
  const length = 4 + 4 + bodyBytes.length + 2;
  const packet = Buffer.alloc(4 + length);
  packet.writeInt32LE(length, 0);
  packet.writeInt32LE(id, 4);
  packet.writeInt32LE(type, 8);
  bodyBytes.copy(packet, 12);
  return packet;
}

interface Pending {
  resolve: (packet: { id: number; body: string }) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

/**
 * Minimal Source RCON client for Minecraft. One request at a time per id;
 * Minecraft answers commands in order, so this is enough for our use.
 */
export class RconClient implements Rcon {
  private buffer = Buffer.alloc(0);
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private closedError: Error | null = null;

  private constructor(
    private readonly socket: Socket,
    private readonly timeoutMs: number,
  ) {
    socket.on('data', (chunk) => {
      this.onData(chunk);
    });
    socket.on('close', () => {
      this.failAll(new RconError('RCON connection closed'));
    });
    socket.on('error', (error) => {
      this.failAll(new RconError(`RCON error: ${error.message}`));
    });
  }

  static async connect(options: RconOptions): Promise<RconClient> {
    const timeoutMs = options.timeoutMs ?? 5000;
    const socket = await new Promise<Socket>((resolve, reject) => {
      const s = connect({ host: options.host, port: options.port });
      const timer = setTimeout(() => {
        s.destroy();
        reject(new RconError('RCON connect timed out'));
      }, timeoutMs);
      s.once('connect', () => {
        clearTimeout(timer);
        resolve(s);
      });
      s.once('error', (error) => {
        clearTimeout(timer);
        reject(new RconError(`RCON connect failed: ${error.message}`));
      });
    });
    const client = new RconClient(socket, timeoutMs);
    try {
      const reply = await client.request(AUTH, options.password);
      if (reply.id === -1) throw new RconError('RCON authentication failed');
      return client;
    } catch (error) {
      client.close();
      throw error;
    }
  }

  async send(command: string): Promise<string> {
    const reply = await this.request(EXEC_COMMAND, command);
    return reply.body;
  }

  close(): void {
    this.socket.destroy();
  }

  private request(type: number, body: string): Promise<{ id: number; body: string }> {
    if (this.closedError) return Promise.reject(this.closedError);
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new RconError('RCON request timed out'));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.write(encode(id, type, body));
    });
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 4) {
      const length = this.buffer.readInt32LE(0);
      if (this.buffer.length < 4 + length) return;
      const id = this.buffer.readInt32LE(4);
      const body = this.buffer.toString('utf8', 12, 4 + length - 2);
      this.buffer = this.buffer.subarray(4 + length);
      // A failed auth answers with id -1, which belongs to the oldest pending request
      const key = id === -1 ? this.pending.keys().next().value : id;
      if (key === undefined) continue;
      const pending = this.pending.get(key);
      if (!pending) continue;
      this.pending.delete(key);
      clearTimeout(pending.timer);
      pending.resolve({ id, body });
    }
  }

  private failAll(error: Error): void {
    this.closedError ??= error;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}

/** Run one command over a short-lived connection. */
export async function runRcon(connector: RconConnector, command: string): Promise<string> {
  const rcon = await connector();
  try {
    return await rcon.send(command);
  } finally {
    rcon.close();
  }
}
