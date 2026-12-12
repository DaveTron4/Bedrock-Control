import { describe, expect, it, vi } from 'vitest';
import { pair, PairingError } from './pairing.js';

const hostId = '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b';
const token = 't'.repeat(43);

function fakeFetch(status: number, body: unknown) {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));
}

describe('pair', () => {
  it('posts the code and returns the token', async () => {
    const fetchImpl = fakeFetch(200, { token, hostId });
    const result = await pair(
      'http://control-plane:8080',
      { code: 'ABCD-EFGH', agentVersion: '0.1.0' },
      fetchImpl,
    );
    expect(result).toEqual({ token, hostId });
    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(url).toEqual(new URL('http://control-plane:8080/pair'));
    expect(init?.method).toBe('POST');
    expect(JSON.parse(init?.body as string)).toEqual({ code: 'ABCD-EFGH', agentVersion: '0.1.0' });
  });

  it.each([
    [404, /invalid, expired or already used/],
    [400, /invalid, expired or already used/],
    [429, /Too many/],
    [500, /answered 500/],
  ])('explains a %i', async (status, message) => {
    await expect(
      pair('http://cp', { code: 'X', agentVersion: '1' }, fakeFetch(status, {})),
    ).rejects.toThrow(message);
  });

  it('rejects an unexpected body', async () => {
    await expect(
      pair('http://cp', { code: 'X', agentVersion: '1' }, fakeFetch(200, { token: 1 })),
    ).rejects.toBeInstanceOf(PairingError);
  });
});
