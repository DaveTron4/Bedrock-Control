import type { PairRequest, PairResponse } from '@craftctl/protocol';
import type { StateStore } from './state/state-store.js';

export type PairFn = (controlPlaneUrl: string, request: PairRequest) => Promise<PairResponse>;

/**
 * Return the saved agent token, pairing first with PAIR_CODE if there is none.
 * Returns null when the agent is unpaired and has no code to pair with.
 */
export async function ensureToken(options: {
  store: StateStore;
  controlPlaneUrl: string;
  pairCode: string | undefined;
  agentVersion: string;
  pair: PairFn;
}): Promise<string | null> {
  const saved = options.store.get().token;
  if (saved) return saved;
  if (!options.pairCode) return null;
  const { token } = await options.pair(options.controlPlaneUrl, {
    code: options.pairCode,
    agentVersion: options.agentVersion,
  });
  await options.store.update({ token });
  return token;
}
