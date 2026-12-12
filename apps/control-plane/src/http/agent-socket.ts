import type { Repository } from '@craftctl/db';
import {
  CLOSE_UNAUTHORIZED,
  CLOSE_UNSUPPORTED_PROTOCOL,
  isProtocolSupported,
  parseAgentMessage,
} from '@craftctl/protocol';
import type { AgentHub, AgentSink } from '../hub/agent-hub.js';

/** The parts of a ws WebSocket this handler uses. */
export interface SocketLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: 'message', listener: (data: Buffer | ArrayBuffer | Buffer[]) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
}

export interface AgentSocketOptions {
  repo: Repository;
  hub: AgentHub;
  log: (message: string) => void;
  /** Close the socket if no hello arrives in time. */
  helloTimeoutMs?: number;
}

function toText(data: Buffer | ArrayBuffer | Buffer[]): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString('utf8');
  return Buffer.isBuffer(data) ? data.toString('utf8') : Buffer.from(data).toString('utf8');
}

/** Extract the bearer token from an Authorization header. */
export function bearerToken(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? '');
  return match?.[1] ?? null;
}

/**
 * Run one agent WebSocket: authenticate the token, require a supported
 * `hello`, then hand messages to the hub until the socket closes.
 */
export function handleAgentSocket(
  socket: SocketLike,
  authorization: string | undefined,
  options: AgentSocketOptions,
): void {
  const { repo, hub, log } = options;
  const sink: AgentSink = {
    send: (text) => {
      socket.send(text);
    },
    close: (code, reason) => {
      socket.close(code, reason);
    },
  };

  // Frames can arrive while the token lookup is still running; keep them in order
  const queue: string[] = [];
  let agent: { agentId: string; hostId: string } | null = null;
  let helloDone = false;
  let closed = false;

  const helloTimer = setTimeout(() => {
    if (!helloDone) socket.close(1008, 'expected hello');
  }, options.helloTimeoutMs ?? 10_000);

  const process = async (raw: string): Promise<void> => {
    if (!agent || closed) return;
    const parsed = parseAgentMessage(raw);
    if (!parsed.ok) {
      log(`Ignoring invalid message from host ${agent.hostId}: ${parsed.error}`);
      return;
    }
    const message = parsed.message;

    if (!helloDone) {
      if (message.type !== 'hello') {
        socket.close(1008, 'expected hello');
        return;
      }
      if (!isProtocolSupported(message.protocolVersion)) {
        socket.close(
          CLOSE_UNSUPPORTED_PROTOCOL,
          'agent protocol version not supported; upgrade the agent',
        );
        return;
      }
      helloDone = true;
      clearTimeout(helloTimer);
      await repo.touchAgent(agent.agentId, {
        agentVersion: message.agentVersion,
        protocolVersion: message.protocolVersion,
      });
      log(`Host ${agent.hostId} connected (agent ${message.agentVersion})`);
      hub.connect(agent.hostId, sink, { joinAddress: message.joinAddress });
      return;
    }

    if (message.type === 'heartbeat') await repo.touchAgent(agent.agentId, {});
    hub.receive(agent.hostId, sink, message);
  };

  // Process strictly in order, one at a time
  let chain = Promise.resolve();
  const enqueue = (raw: string) => {
    chain = chain
      .then(() => process(raw))
      .catch((error: unknown) => {
        log(`Error handling agent message: ${String(error)}`);
      });
  };

  socket.on('message', (data) => {
    const text = toText(data);
    if (agent) enqueue(text);
    else queue.push(text);
  });
  socket.on('close', () => {
    closed = true;
    clearTimeout(helloTimer);
    if (agent && helloDone) {
      log(`Host ${agent.hostId} disconnected`);
      hub.disconnect(agent.hostId, sink);
    }
  });

  const token = bearerToken(authorization);
  void (async () => {
    const found = token ? await repo.findAgentByToken(token) : null;
    if (!found) {
      clearTimeout(helloTimer);
      socket.close(CLOSE_UNAUTHORIZED, 'invalid token');
      return;
    }
    agent = found;
    for (const raw of queue.splice(0)) enqueue(raw);
  })().catch((error: unknown) => {
    log(`Agent authentication failed: ${String(error)}`);
    socket.close(1011, 'internal error');
  });
}
