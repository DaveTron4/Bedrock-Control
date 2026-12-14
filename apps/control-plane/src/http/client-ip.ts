/** Which proxy, if any, sits in front of the HTTP server. */
export type TrustProxy = 'none' | 'cloudflare';

export interface RequestLike {
  ip: string;
  headers: Record<string, string | string[] | undefined>;
}

/**
 * The client's IP for rate limiting. Behind Cloudflare Tunnel every request
 * comes from the tunnel container, so the visitor's address is taken from
 * CF-Connecting-IP. Only trust that header when the server can't be reached
 * except through Cloudflare, or anyone could pick their own rate-limit bucket.
 */
export function clientIp(request: RequestLike, trust: TrustProxy): string {
  if (trust === 'cloudflare') {
    const header = request.headers['cf-connecting-ip'];
    const value = (Array.isArray(header) ? header[0] : header)?.trim();
    if (value) return value;
  }
  return request.ip;
}
