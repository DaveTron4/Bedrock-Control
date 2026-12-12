import type { CommandMessage, ServerState } from '@craftctl/protocol';
import type { AgentHub, AgentInfo, AgentSink } from './agent-hub.js';

export type FakeAgentReply =
  { ok: true; output?: string } | { ok: false; error: string } | 'silent';

/** Default answers, roughly what a real agent says. */
function defaultReply(command: CommandMessage): FakeAgentReply {
  switch (command.type) {
    case 'apply_config':
      return { ok: true, output: 'applied' };
    case 'start':
      return { ok: true, output: 'Starting.' };
    case 'stop':
      return { ok: true, output: 'Stopped. Backup saved (1.0 MB).' };
    case 'restart':
      return { ok: true, output: 'Starting.' };
    case 'logs_tail':
      return { ok: true, output: '[Server thread/INFO]: Done' };
    case 'rcon':
      return { ok: true, output: `ran ${command.command}` };
    case 'backup':
      return { ok: true, output: 'Backup saved (1.0 MB).' };
  }
}

/** An in-memory agent for control-plane tests: answers commands through the hub. */
export class FakeAgent implements AgentSink {
  readonly received: CommandMessage[] = [];
  closed: { code: number; reason: string } | null = null;
  reply: (command: CommandMessage) => FakeAgentReply = defaultReply;
  private seq = 0;

  constructor(
    private readonly hub: AgentHub,
    readonly hostId: string,
  ) {}

  connect(info: AgentInfo = {}): this {
    this.hub.connect(this.hostId, this, info);
    return this;
  }

  send(text: string): void {
    const command = JSON.parse(text) as CommandMessage;
    this.received.push(command);
    const reply = this.reply(command);
    if (reply === 'silent') return;
    queueMicrotask(() => {
      this.hub.receive(this.hostId, this, { type: 'result', id: command.id, ...reply });
    });
  }

  close(code: number, reason: string): void {
    this.closed = { code, reason };
  }

  reportState(state: ServerState): void {
    this.hub.receive(this.hostId, this, { type: 'state', id: `s${this.seq++}`, state });
  }

  reportPlayers(names: string[], max = 10): void {
    this.hub.receive(this.hostId, this, {
      type: 'players',
      id: `p${this.seq++}`,
      online: names.length,
      max,
      names,
    });
  }

  /** Commands received of one type. */
  sent<T extends CommandMessage['type']>(type: T): Extract<CommandMessage, { type: T }>[] {
    return this.received.filter((c): c is Extract<CommandMessage, { type: T }> => c.type === type);
  }
}
