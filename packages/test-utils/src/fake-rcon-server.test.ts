import { Rcon } from 'rcon-client';
import { afterEach, describe, expect, it } from 'vitest';
import { encodePacket, startFakeRconServer, type FakeRconServer } from './fake-rcon-server.js';

let server: FakeRconServer | undefined;

afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe('encodePacket', () => {
  it('writes length, id, type, body and two NUL terminators', () => {
    const packet = encodePacket(7, 2, 'hi');
    expect(packet.readInt32LE(0)).toBe(12);
    expect(packet.readInt32LE(4)).toBe(7);
    expect(packet.readInt32LE(8)).toBe(2);
    expect(packet.toString('utf8', 12, 14)).toBe('hi');
    expect(packet.subarray(14)).toEqual(Buffer.from([0, 0]));
  });
});

describe('startFakeRconServer', () => {
  it('answers commands from a real RCON client', async () => {
    server = await startFakeRconServer({
      password: 'secret',
      handler: (cmd) => (cmd === 'list' ? 'There are 1 of a max of 10 players online: Alex' : ''),
    });

    const rcon = await Rcon.connect({ host: '127.0.0.1', port: server.port, password: 'secret' });
    try {
      expect(await rcon.send('list')).toBe('There are 1 of a max of 10 players online: Alex');
      expect(await rcon.send('save-all')).toBe('');
    } finally {
      await rcon.end();
    }
    expect(server.commands).toEqual(['list', 'save-all']);
  });

  it('rejects a wrong password', async () => {
    server = await startFakeRconServer({ password: 'secret' });
    await expect(
      Rcon.connect({ host: '127.0.0.1', port: server.port, password: 'wrong' }),
    ).rejects.toThrow();
    expect(server.commands).toEqual([]);
  });
});
