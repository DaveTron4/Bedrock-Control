import { JoinAddressSchema } from '@craftctl/protocol';
import { z } from 'zod';

const optionalString = z
  .string()
  .trim()
  .transform((value) => (value === '' ? undefined : value))
  .optional();

const EnvSchema = z.object({
  CONTROL_PLANE_URL: z.url().default('http://control-plane:8080'),
  /** One-time code from /setup. Only needed for the first start. */
  PAIR_CODE: optionalString,
  STATE_DIR: z.string().default('/state'),
  /** The Minecraft data volume, mounted into the agent too so it can back up worlds. */
  DATA_DIR: z.string().default('/data'),
  MC_CONTAINER_NAME: z.string().default('craftctl-mc'),
  MC_DATA_VOLUME: z.string().default('craftctl_mc-data'),
  MC_NETWORK: z.string().default('craftctl_default'),
  MC_HOST_PORT: z.coerce.number().int().min(1).max(65535).default(25565),
  /** Where the agent reaches RCON. Defaults to the container name on the shared network. */
  MC_RCON_HOST: optionalString,
  /** The address players use, e.g. your playit.gg tunnel address. Shown in Discord. */
  MC_PUBLIC_ADDRESS: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() || undefined : value),
    JoinAddressSchema.optional(),
  ),
  BACKUP_KEEP: z.coerce.number().int().min(1).max(100).default(5),
  POLL_INTERVAL_SECONDS: z.coerce.number().int().min(5).max(300).default(30),
});

export type AgentEnv = z.infer<typeof EnvSchema> & { MC_RCON_HOST: string };

/** Validate the agent's environment variables. Throws a readable error. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): AgentEnv {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid agent environment:\n${z.prettifyError(result.error)}`);
  }
  return {
    ...result.data,
    MC_RCON_HOST: result.data.MC_RCON_HOST ?? result.data.MC_CONTAINER_NAME,
  };
}

/** ws(s)://host/agent for an http(s) control-plane URL. */
export function agentSocketUrl(controlPlaneUrl: string): string {
  const url = new URL('/agent', controlPlaneUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return url.toString();
}
