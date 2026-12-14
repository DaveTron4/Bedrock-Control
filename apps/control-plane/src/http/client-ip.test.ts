import { describe, expect, it } from 'vitest';
import { clientIp } from './client-ip.js';

describe('clientIp', () => {
  const request = (headers: Record<string, string | string[] | undefined>) => ({
    ip: '172.18.0.5',
    headers,
  });

  it('ignores forwarding headers unless a proxy is trusted', () => {
    expect(clientIp(request({ 'cf-connecting-ip': '203.0.113.9' }), 'none')).toBe('172.18.0.5');
  });

  it("uses Cloudflare's visitor address when trusted", () => {
    expect(clientIp(request({ 'cf-connecting-ip': ' 203.0.113.9 ' }), 'cloudflare')).toBe(
      '203.0.113.9',
    );
    expect(clientIp(request({ 'cf-connecting-ip': ['198.51.100.1', 'x'] }), 'cloudflare')).toBe(
      '198.51.100.1',
    );
  });

  it('falls back to the socket address when the header is missing', () => {
    expect(clientIp(request({}), 'cloudflare')).toBe('172.18.0.5');
    expect(clientIp(request({ 'cf-connecting-ip': '  ' }), 'cloudflare')).toBe('172.18.0.5');
  });
});
