import { createServer, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';

/** Source RCON packet types (as used by Minecraft). */
const PacketType = {
  RESPONSE_VALUE: 0,
  EXEC_COMMAND: 2,
  AUTH_RESPONSE: 2,
  AUTH: 3,
} as const;

export interface FakeRconOptions {
  password: string;
  /** Produces the response body for each command. Defaults to an empty response. */
  handler?: (command: string) => string;
}

export interface FakeRconServer {
  readonly port: number;
  /** Every command received after a successful auth, in order. */
  readonly commands: readonly string[];
  close(): Promise<void>;
}

export function encodePacket(id: number, type: number, body: string): Buffer {
  const bodyBytes = Buffer.from(body, 'utf8');
  // length = id(4) + type(4) + body + two NUL terminators
  const length = 4 + 4 + bodyBytes.length + 2;
  const packet = Buffer.alloc(4 + length);
  packet.writeInt32LE(length, 0);
  packet.writeInt32LE(id, 4);
  packet.writeInt32LE(type, 8);
  bodyBytes.copy(packet, 12);
  return packet;
}

/**
 * Minimal Minecraft-compatible RCON server for tests. Lets agent code talk to
 * "a Minecraft server" without running Java.
 */
export async function startFakeRconServer(options: FakeRconOptions): Promise<FakeRconServer> {
  const commands: string[] = [];
  const sockets = new Set<Socket>();

  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    let buffer = Buffer.alloc(0);
    let authenticated = false;

    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      while (buffer.length >= 4) {
        const length = buffer.readInt32LE(0);
        if (buffer.length < 4 + length) break;
        const id = buffer.readInt32LE(4);
        const type = buffer.readInt32LE(8);
        const body = buffer.toString('utf8', 12, 4 + length - 2);
        buffer = buffer.subarray(4 + length);

        if (type === PacketType.AUTH) {
          authenticated = body === options.password;
          socket.write(encodePacket(authenticated ? id : -1, PacketType.AUTH_RESPONSE, ''));
        } else if (type === PacketType.EXEC_COMMAND && authenticated) {
          commands.push(body);
          const response = options.handler?.(body) ?? '';
          socket.write(encodePacket(id, PacketType.RESPONSE_VALUE, response));
        } else {
          socket.destroy();
        }
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    port,
    commands,
    close: () =>
      new Promise<void>((resolve, reject) => {
        for (const socket of sockets) socket.destroy();
        server.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      }),
  };
}
