import { PairResponseSchema, type PairRequest, type PairResponse } from '@craftctl/protocol';

export class PairingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PairingError';
  }
}

/** Exchange a one-time pairing code from `/setup` for this agent's token. */
export async function pair(
  controlPlaneUrl: string,
  request: PairRequest,
  fetchImpl: typeof fetch = fetch,
): Promise<PairResponse> {
  const response = await fetchImpl(new URL('/pair', controlPlaneUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(request),
  });
  if (response.status === 400 || response.status === 404) {
    throw new PairingError(
      'The pairing code is invalid, expired or already used. Run /setup in Discord for a new one.',
    );
  }
  if (response.status === 429) {
    throw new PairingError('Too many pairing attempts. Wait a minute and try again.');
  }
  if (!response.ok) {
    throw new PairingError(`Pairing failed: the control plane answered ${response.status}.`);
  }
  const parsed = PairResponseSchema.safeParse(await response.json());
  if (!parsed.success) throw new PairingError('Pairing failed: unexpected response.');
  return parsed.data;
}
