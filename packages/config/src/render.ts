import type { Loader, ServerConfig } from './schema.js';

const LOADER_TYPE: Record<Loader, string> = {
  vanilla: 'VANILLA',
  paper: 'PAPER',
  fabric: 'FABRIC',
  forge: 'FORGE',
  neoforge: 'NEOFORGE',
};

type ManagedKey = Exclude<keyof ServerConfig, 'edition' | 'unmanaged' | 'idleTimeoutMinutes'>;

/** How each managed config key maps onto itzg/minecraft-server environment variables. */
const RENDERERS: { [K in ManagedKey]: (value: ServerConfig[K]) => Record<string, string> } = {
  version: (v) => ({ VERSION: v === 'latest' ? 'LATEST' : v }),
  loader: (v) => ({ TYPE: LOADER_TYPE[v] }),
  motd: (v) => ({ MOTD: v }),
  maxPlayers: (v) => ({ MAX_PLAYERS: String(v) }),
  difficulty: (v) => ({ DIFFICULTY: v }),
  gamemode: (v) => ({ MODE: v }),
  pvp: (v) => ({ PVP: String(v) }),
  memoryGb: (v) => ({ MEMORY: `${v}G` }),
  // ENFORCE kicks players who are removed from the whitelist while online
  whitelistEnabled: (v) => ({ ENABLE_WHITELIST: String(v), ENFORCE_WHITELIST: String(v) }),
  // SYNCHRONIZE makes the server's whitelist.json/ops.json match this list exactly
  whitelist: (v) =>
    v.length > 0 ? { WHITELIST: v.join(','), EXISTING_WHITELIST_FILE: 'SYNCHRONIZE' } : {},
  ops: (v) => (v.length > 0 ? { OPS: v.join(','), EXISTING_OPS_FILE: 'SYNCHRONIZE' } : {}),
};

export interface RenderOptions {
  /** The server owner must accept the Minecraft EULA in /setup before we may run the server. */
  eulaAccepted: boolean;
}

export class EulaNotAcceptedError extends Error {
  constructor() {
    super('The Minecraft EULA has not been accepted for this server');
    this.name = 'EulaNotAcceptedError';
  }
}

/**
 * Render a config document into environment variables for the
 * itzg/minecraft-server container. Keys listed in `config.unmanaged` are
 * skipped so manual edits on the host are left alone.
 */
export function renderItzgEnv(
  config: ServerConfig,
  options: RenderOptions,
): Record<string, string> {
  if (!options.eulaAccepted) throw new EulaNotAcceptedError();

  const env: Record<string, string> = { EULA: 'TRUE' };
  const unmanaged = new Set(config.unmanaged);

  for (const key of Object.keys(RENDERERS) as ManagedKey[]) {
    if (unmanaged.has(key)) continue;
    const render = RENDERERS[key] as (value: ServerConfig[ManagedKey]) => Record<string, string>;
    Object.assign(env, render(config[key]));
  }
  return env;
}

/** Config keys a user may hand over to manual control with `/config unmanage`. */
export const MANAGEABLE_KEYS = Object.keys(RENDERERS) as readonly ManagedKey[];
