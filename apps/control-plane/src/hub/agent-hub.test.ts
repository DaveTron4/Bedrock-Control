import { CLOSE_REPLACED, type CommandMessage } from '@craftctl/protocol';
import { describe, expect, it, vi } from 'vitest';
import { AgentHub, AgentOfflineError, AgentTimeoutError, type AgentSink } from './agent-hub.js';

class FakeSink implements AgentSink {
  sent: CommandMessage[] = [];
  closed: { code: number; reason: string } | null = null;
  send(text: string): void {
    this.sent.push(JSON.parse(text) as CommandMessage);
  }
  close(code: number, reason: string): void {
    this.closed = { code, reason };
  }
}

const HOST = 'host-1';

function setup(options: ConstructorParameters<typeof AgentHub>[0] = {}) {
  const hub = new AgentHub(options);
  const sink = new FakeSink();
  hub.connect(HOST, sink);
  return { hub, sink };
}

describe('AgentHub', () => {
  it('tracks online agents and notifies listeners', () => {
    const onConnected = vi.fn();
    const onDisconnected = vi.fn();
    const { hub, sink } = setup({ onConnected, onDisconnected });
    expect(hub.isOnline(HOST)).toBe(true);
    expect(onConnected).toHaveBeenCalledWith(HOST);
    hub.disconnect(HOST, sink);
    expect(hub.isOnline(HOST)).toBe(false);
    expect(onDisconnected).toHaveBeenCalledWith(HOST);
  });

  it('keeps the join address per session', () => {
    const { hub } = setup();
    expect(hub.getJoinAddress(HOST)).toBeNull();
    hub.connect(HOST, new FakeSink(), { joinAddress: 'friends.joinmc.link' });
    expect(hub.getJoinAddress(HOST)).toBe('friends.joinmc.link');
    hub.kick(HOST, 1000, 'bye');
    expect(hub.getJoinAddress(HOST)).toBeNull();
  });

  it('sends commands with ids and resolves on the matching result', async () => {
    const { hub, sink } = setup();
    const pending = hub.request(HOST, { type: 'stop', warnSeconds: 30 });
    const sent = sink.sent[0];
    expect(sent).toMatchObject({ type: 'stop', warnSeconds: 30 });
    hub.receive(HOST, sink, { type: 'result', id: 'other', ok: true });
    hub.receive(HOST, sink, { type: 'result', id: sent?.id ?? '', ok: true, output: 'Stopped' });
    await expect(pending).resolves.toMatchObject({ ok: true, output: 'Stopped' });
  });

  it('rejects requests when offline, on timeout and on disconnect', async () => {
    const hub = new AgentHub();
    await expect(hub.request(HOST, { type: 'start' })).rejects.toBeInstanceOf(AgentOfflineError);

    const { hub: hub2, sink } = setup();
    await expect(hub2.request(HOST, { type: 'start' }, 10)).rejects.toBeInstanceOf(
      AgentTimeoutError,
    );
    const pending = hub2.request(HOST, { type: 'start' });
    hub2.disconnect(HOST, sink);
    await expect(pending).rejects.toBeInstanceOf(AgentOfflineError);
  });

  it('records state and players, and clears players when not ready', () => {
    const onState = vi.fn();
    const { hub, sink } = setup({ onState });
    expect(hub.getState(HOST)).toBeNull();
    hub.receive(HOST, sink, { type: 'state', id: '1', state: 'ready' });
    hub.receive(HOST, sink, { type: 'players', id: '2', online: 1, max: 10, names: ['Al'] });
    expect(hub.getState(HOST)).toBe('ready');
    expect(hub.getPlayers(HOST)).toEqual({ online: 1, max: 10, names: ['Al'] });
    hub.receive(HOST, sink, { type: 'state', id: '3', state: 'stopping' });
    expect(hub.getPlayers(HOST)).toBeNull();
    expect(onState).toHaveBeenLastCalledWith(HOST, 'stopping');
  });

  it('waits for a state', async () => {
    const { hub, sink } = setup();
    const waiting = hub.waitForState(HOST, ['ready', 'stopped'], 1000);
    hub.receive(HOST, sink, { type: 'state', id: '1', state: 'starting' });
    hub.receive(HOST, sink, { type: 'state', id: '2', state: 'ready' });
    await expect(waiting).resolves.toBe('ready');
    await expect(hub.waitForState(HOST, ['ready'], 1000)).resolves.toBe('ready');
    await expect(hub.waitForState(HOST, ['stopped'], 10)).rejects.toBeInstanceOf(AgentTimeoutError);
    await expect(hub.waitForState('nope', ['ready'], 10)).rejects.toBeInstanceOf(AgentOfflineError);
    const dropped = hub.waitForState(HOST, ['stopped'], 1000);
    hub.disconnect(HOST, sink);
    await expect(dropped).rejects.toBeInstanceOf(AgentOfflineError);
  });

  it('forwards events', () => {
    const onEvent = vi.fn();
    const { hub, sink } = setup({ onEvent });
    const event = { type: 'event', id: 'e', kind: 'idle_stop', message: 'bye' } as const;
    hub.receive(HOST, sink, event);
    hub.receive(HOST, sink, { type: 'heartbeat', id: 'h' });
    expect(onEvent).toHaveBeenCalledWith(HOST, event);
  });

  it('replaces an older connection and ignores its messages', () => {
    const onState = vi.fn();
    const { hub, sink: old } = setup({ onState });
    const fresh = new FakeSink();
    hub.connect(HOST, fresh);
    expect(old.closed?.code).toBe(CLOSE_REPLACED);
    hub.receive(HOST, old, { type: 'state', id: '1', state: 'ready' });
    expect(onState).not.toHaveBeenCalled();
    hub.disconnect(HOST, old);
    expect(hub.isOnline(HOST)).toBe(true);
  });

  it('kicks a host and closes silent agents', () => {
    let now = 0;
    const { hub, sink } = setup({ now: () => now, heartbeatTimeoutMs: 1000 });
    hub.kick('unknown', 4001, 'x');
    now = 500;
    hub.receive(HOST, sink, { type: 'heartbeat', id: 'h' });
    now = 1400;
    hub.sweep();
    expect(hub.isOnline(HOST)).toBe(true);
    now = 1600;
    hub.sweep();
    expect(hub.isOnline(HOST)).toBe(false);
    expect(sink.closed?.reason).toBe('heartbeat timeout');

    const other = new FakeSink();
    hub.connect(HOST, other);
    hub.kick(HOST, 4001, 're-paired');
    expect(other.closed).toEqual({ code: 4001, reason: 're-paired' });
  });
});
