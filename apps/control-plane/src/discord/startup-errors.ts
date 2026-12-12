/** Turn a Discord startup failure into one line the user can act on; null if unrecognised. */
export function describeDiscordStartupError(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const status = 'status' in error ? error.status : undefined;
  const code = 'code' in error ? error.code : undefined;
  const message = error instanceof Error ? error.message : '';

  // REST 401, or the gateway's "An invalid token was provided."
  if (status === 401 || code === 'TokenInvalid' || /invalid token/i.test(message)) {
    return 'Discord rejected DISCORD_TOKEN. Reset it under Developer Portal → Bot → Reset Token, put it in .env, then run `docker compose up -d control-plane` (restart does not reload .env).';
  }
  if (status === 403 || status === 404) {
    return 'Discord refused to register commands. Check that DISCORD_CLIENT_ID is the Application ID of the same app as the token, that DISCORD_DEV_GUILD_ID is your server ID, and that the bot was invited with the applications.commands scope.';
  }
  if (code === 'DisallowedIntents') {
    return 'Discord refused the bot intents. This bot only needs the default Guilds intent; check the Bot page in the Developer Portal.';
  }
  return null;
}
