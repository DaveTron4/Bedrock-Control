export interface PlayerInfo {
  online: number;
  max: number;
  names: string[];
}

const LIST_PATTERN = /There are (\d+) of a max(?: of)? (\d+) players online[:.]?(.*)/is;

/**
 * Parse the Minecraft `list` command output, e.g.
 * "There are 2 of a max of 20 players online: Alice, Bob".
 *
 * Returns null when the output isn't recognized. Callers must treat null as
 * "unknown", never as zero players: guessing zero would let idle shutdown
 * stop a server people are playing on.
 */
export function parseListResponse(response: string): PlayerInfo | null {
  // Strip Minecraft § colour codes some loaders add
  const clean = response.replace(/§./g, '');
  const match = LIST_PATTERN.exec(clean);
  if (!match) return null;

  const [, online = '0', max = '0', rest = ''] = match;
  const names = rest
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name.length > 0);

  return { online: Number.parseInt(online, 10), max: Number.parseInt(max, 10), names };
}
