import { z } from 'zod';

const optionalString = z
  .string()
  .trim()
  .transform((value) => (value === '' ? undefined : value))
  .optional();

/** Strip what people often paste around a token: whitespace, quotes and a "Bot " prefix. */
export function normalizeToken(raw: string): string {
  return raw
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim()
    .replace(/^Bot\s+/i, '');
}

const EnvSchema = z
  .object({
    DISCORD_TOKEN: z
      .string()
      .transform(normalizeToken)
      .pipe(
        z
          .string()
          .min(1, 'DISCORD_TOKEN is required (Developer Portal → Bot → Reset Token)')
          .regex(
            /^[\w-]+\.[\w-]+\.[\w-]+$/,
            "DISCORD_TOKEN doesn't look like a bot token (three parts separated by dots). Copy it from Bot → Reset Token, not OAuth2 → Client Secret",
          ),
      ),
    DISCORD_CLIENT_ID: z.string().regex(/^\d+$/, 'DISCORD_CLIENT_ID must be the Application ID'),
    /** Register commands in one guild only: they appear instantly. Use for development. */
    DISCORD_DEV_GUILD_ID: optionalString.pipe(z.string().regex(/^\d+$/).optional()),
    DATABASE_URL: z.string().startsWith('postgres', 'DATABASE_URL must be a postgres:// URL'),
    HOST: z.string().default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    /** How agents reach this control plane; shown in /setup instructions. */
    AGENT_CONTROL_PLANE_URL: z.url().default('http://control-plane:8080'),
    /** The address players type into Minecraft. */
    MC_CONNECT_ADDRESS: z.string().min(1).default('localhost'),
    /** Agent image written into the compose file that /setup start hands out. */
    AGENT_IMAGE: z
      .string()
      .regex(
        /^[a-z0-9./_:-]+$/,
        'AGENT_IMAGE must be an image reference like ghcr.io/owner/name:tag',
      )
      .default('ghcr.io/davetron4/craftctl-agent:stable'),
    /**
     * Which proxy sits in front of the HTTP server. "cloudflare" trusts the
     * CF-Connecting-IP header for rate limits; only set it when port 8080 is not
     * reachable except through the tunnel.
     */
    TRUST_PROXY: z.enum(['none', 'cloudflare']).default('none'),
    /** One-time cleanup: remove guild-only commands from these guilds (comma-separated IDs). */
    DISCORD_CLEAR_GUILD_COMMANDS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((id) => id.trim())
          .filter((id) => id !== ''),
      )
      .pipe(z.array(z.string().regex(/^\d+$/, 'guild IDs must be numbers'))),
  })
  .refine(
    (env) =>
      env.DISCORD_DEV_GUILD_ID === undefined ||
      !env.DISCORD_CLEAR_GUILD_COMMANDS.includes(env.DISCORD_DEV_GUILD_ID),
    {
      error:
        'DISCORD_CLEAR_GUILD_COMMANDS must not include DISCORD_DEV_GUILD_ID, or the commands just registered there would be removed',
      path: ['DISCORD_CLEAR_GUILD_COMMANDS'],
    },
  );

export type ControlPlaneEnv = z.infer<typeof EnvSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): ControlPlaneEnv {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    throw new Error(`Invalid control-plane environment:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
