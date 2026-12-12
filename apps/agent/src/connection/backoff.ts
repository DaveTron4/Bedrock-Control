/**
 * Reconnect delay for attempt n (0-based): exponential from 1 s up to 60 s,
 * with "equal jitter" (half fixed, half random) so many agents restarting at
 * once don't reconnect in lockstep.
 */
export function backoffDelay(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(60_000, 1000 * 2 ** attempt);
  return base / 2 + (base / 2) * random();
}
