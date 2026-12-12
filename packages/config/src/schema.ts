import { z } from 'zod';

export const LOADERS = ['vanilla', 'paper', 'fabric', 'forge', 'neoforge'] as const;
export type Loader = (typeof LOADERS)[number];

/**
 * The server configuration document. Stored per server in Postgres, edited by
 * Discord commands, and rendered on the agent into itzg/minecraft-server env vars.
 */
export const ServerConfigSchema = z.object({
  edition: z.literal('java'),
  /** "latest" or a release like 1.21.4 */
  version: z.string().regex(/^(latest|\d+\.\d+(\.\d+)?)$/, 'must be "latest" or like 1.21.4'),
  loader: z.enum(LOADERS),
  motd: z.string().max(256),
  maxPlayers: z.number().int().min(1).max(100),
  difficulty: z.enum(['peaceful', 'easy', 'normal', 'hard']),
  gamemode: z.enum(['survival', 'creative', 'adventure', 'spectator']),
  pvp: z.boolean(),
  memoryGb: z.number().int().min(1).max(64),
  whitelistEnabled: z.boolean(),
  idleTimeoutMinutes: z.number().int().min(5).max(120),
  /**
   * Settings the user has taken over manually (`/config unmanage`).
   * The renderer never emits these, so hand edits on the host survive.
   */
  unmanaged: z.array(z.string()),
});

export type ServerConfig = z.infer<typeof ServerConfigSchema>;

export const DEFAULT_CONFIG: ServerConfig = {
  edition: 'java',
  version: 'latest',
  loader: 'vanilla',
  motd: 'A Minecraft server',
  maxPlayers: 10,
  difficulty: 'normal',
  gamemode: 'survival',
  pvp: true,
  memoryGb: 2,
  whitelistEnabled: true,
  idleTimeoutMinutes: 30,
  unmanaged: [],
};

/** Validate an untrusted config document (from the DB or the wire). */
export function parseServerConfig(input: unknown): ServerConfig {
  return ServerConfigSchema.parse(input);
}
