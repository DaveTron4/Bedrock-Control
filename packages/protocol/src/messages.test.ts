import { describe, expect, it } from 'vitest';
import {
  MIN_SUPPORTED_PROTOCOL_VERSION,
  PROTOCOL_VERSION,
  isProtocolSupported,
  parseAgentMessage,
  parseCommandMessage,
} from './messages.js';

describe('isProtocolSupported', () => {
  it('accepts versions in the supported range', () => {
    expect(isProtocolSupported(PROTOCOL_VERSION)).toBe(true);
    expect(isProtocolSupported(MIN_SUPPORTED_PROTOCOL_VERSION)).toBe(true);
  });

  it('rejects versions outside the range or non-integers', () => {
    expect(isProtocolSupported(PROTOCOL_VERSION + 1)).toBe(false);
    expect(isProtocolSupported(0)).toBe(false);
    expect(isProtocolSupported(1.5)).toBe(false);
  });
});

describe('parseAgentMessage', () => {
  it('parses a valid hello', () => {
    const result = parseAgentMessage(
      JSON.stringify({
        type: 'hello',
        id: 'm1',
        protocolVersion: 1,
        agentVersion: '0.1.0',
        capabilities: ['docker'],
      }),
    );
    expect(result).toEqual({
      ok: true,
      message: {
        type: 'hello',
        id: 'm1',
        protocolVersion: 1,
        agentVersion: '0.1.0',
        capabilities: ['docker'],
      },
    });
  });

  it('accepts an optional join address in hello and rejects malformed ones', () => {
    const base = {
      type: 'hello',
      id: 'm1',
      protocolVersion: 1,
      agentVersion: '0.1.0',
      capabilities: [],
    };
    for (const joinAddress of ['friends.joinmc.link', 'mc.example.com:25565', '203.0.113.5']) {
      expect(parseAgentMessage(JSON.stringify({ ...base, joinAddress })).ok).toBe(true);
    }
    for (const joinAddress of [
      '',
      'http://x.com',
      'a b',
      'x.com:0',
      'x.com:65536',
      '-x.com',
      'x'.repeat(256),
    ]) {
      expect(parseAgentMessage(JSON.stringify({ ...base, joinAddress })).ok).toBe(false);
    }
  });

  it('parses a state update', () => {
    const result = parseAgentMessage(JSON.stringify({ type: 'state', id: 'm2', state: 'ready' }));
    expect(result.ok).toBe(true);
  });

  it('rejects invalid JSON without throwing', () => {
    expect(parseAgentMessage('{not json')).toEqual({ ok: false, error: 'invalid JSON' });
  });

  it('rejects unknown message types', () => {
    const result = parseAgentMessage(JSON.stringify({ type: 'nope', id: 'x' }));
    expect(result.ok).toBe(false);
  });

  it('rejects an unknown server state', () => {
    const result = parseAgentMessage(JSON.stringify({ type: 'state', id: 'x', state: 'exploded' }));
    expect(result.ok).toBe(false);
  });

  it('parses an event', () => {
    const result = parseAgentMessage(
      JSON.stringify({ type: 'event', id: 'e1', kind: 'idle_stop', message: 'Stopped' }),
    );
    expect(result.ok).toBe(true);
  });

  it('rejects an unknown event kind', () => {
    const result = parseAgentMessage(
      JSON.stringify({ type: 'event', id: 'e1', kind: 'party', message: '' }),
    );
    expect(result.ok).toBe(false);
  });

  it('rejects negative player counts', () => {
    const result = parseAgentMessage(
      JSON.stringify({ type: 'players', id: 'x', online: -1, max: 10, names: [] }),
    );
    expect(result.ok).toBe(false);
  });
});

describe('parseCommandMessage', () => {
  it('parses a stop command', () => {
    const result = parseCommandMessage(JSON.stringify({ type: 'stop', id: 'c1', warnSeconds: 30 }));
    expect(result).toEqual({ ok: true, message: { type: 'stop', id: 'c1', warnSeconds: 30 } });
  });

  it('requires apply_config to say whether the EULA is accepted', () => {
    const base = { type: 'apply_config', id: 'c4', configVersion: 1, config: {} };
    expect(parseCommandMessage(JSON.stringify(base)).ok).toBe(false);
    expect(parseCommandMessage(JSON.stringify({ ...base, eulaAccepted: true })).ok).toBe(true);
  });

  it('rejects an rcon command that is too long', () => {
    const result = parseCommandMessage(
      JSON.stringify({ type: 'rcon', id: 'c2', command: 'x'.repeat(257) }),
    );
    expect(result.ok).toBe(false);
  });

  it('rejects a log tail outside the allowed range', () => {
    const result = parseCommandMessage(JSON.stringify({ type: 'logs_tail', id: 'c3', lines: 0 }));
    expect(result.ok).toBe(false);
  });
});
