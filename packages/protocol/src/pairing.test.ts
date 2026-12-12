import { describe, expect, it } from 'vitest';
import { PairRequestSchema, PairResponseSchema } from './pairing.js';

describe('pairing schemas', () => {
  it('accepts a pairing request', () => {
    expect(PairRequestSchema.parse({ code: 'ABCD-EFGH', agentVersion: '0.1.0' })).toEqual({
      code: 'ABCD-EFGH',
      agentVersion: '0.1.0',
    });
  });

  it('rejects an empty code', () => {
    expect(PairRequestSchema.safeParse({ code: '', agentVersion: '0.1.0' }).success).toBe(false);
  });

  it('requires a long token and a uuid host id', () => {
    const hostId = '1b4e28ba-2fa1-4d3b-a3f5-ef19b5a7633b';
    expect(PairResponseSchema.safeParse({ token: 'x'.repeat(43), hostId }).success).toBe(true);
    expect(PairResponseSchema.safeParse({ token: 'short', hostId }).success).toBe(false);
    expect(PairResponseSchema.safeParse({ token: 'x'.repeat(43), hostId: 'nope' }).success).toBe(
      false,
    );
  });
});
