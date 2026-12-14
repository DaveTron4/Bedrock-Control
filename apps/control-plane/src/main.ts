import { connectPostgres, Repository } from '@craftctl/db';
import { createControlPlane } from './app.js';
import type { Notifier } from './core/notifications.js';
import {
  clearGuildCommands,
  registerCommands,
  startDiscordBot,
} from './discord/discord.adapter.js';
import { describeDiscordStartupError } from './discord/startup-errors.js';
import { loadEnv } from './env.js';
import { CONTROL_PLANE_VERSION } from './version.js';

const log = (message: string, error?: unknown) => {
  if (error === undefined) console.log(`[control-plane] ${message}`);
  else console.error(`[control-plane] ${message}:`, error);
};

async function main(): Promise<void> {
  const env = loadEnv();
  log(`Starting craftctl control plane ${CONTROL_PLANE_VERSION}`);

  const { db, close } = await connectPostgres(env.DATABASE_URL);
  log('Database ready (migrations applied)');
  const repo = new Repository(db);

  // The Discord client starts after the hub, so notifications go through a late-bound notifier
  let discordNotifier: Notifier | null = null;
  const notifier: Notifier = {
    notify: (channelId, text) => discordNotifier?.notify(channelId, text) ?? Promise.resolve(),
  };

  const cp = await createControlPlane({
    repo,
    notifier,
    log,
    agentControlPlaneUrl: env.AGENT_CONTROL_PLANE_URL,
    connectAddress: env.MC_CONNECT_ADDRESS,
    agentImage: env.AGENT_IMAGE,
    trustProxy: env.TRUST_PROXY,
  });

  await registerCommands({
    token: env.DISCORD_TOKEN,
    clientId: env.DISCORD_CLIENT_ID,
    guildId: env.DISCORD_DEV_GUILD_ID,
    commands: cp.registry.toJSON(),
  });
  log(
    env.DISCORD_DEV_GUILD_ID
      ? `Registered commands in guild ${env.DISCORD_DEV_GUILD_ID}`
      : 'Registered global commands (they can take up to an hour to appear)',
  );
  for (const guildId of env.DISCORD_CLEAR_GUILD_COMMANDS) {
    await clearGuildCommands({
      token: env.DISCORD_TOKEN,
      clientId: env.DISCORD_CLIENT_ID,
      guildId,
    });
    log(`Removed guild-only commands from guild ${guildId}`);
  }

  const bot = await startDiscordBot({
    token: env.DISCORD_TOKEN,
    registry: cp.registry,
    services: cp.services,
    log,
  });
  discordNotifier = bot.notifier;

  await cp.http.listen({ host: env.HOST, port: env.PORT });
  log(`Listening on ${env.HOST}:${env.PORT}`);

  const sweep = setInterval(() => {
    cp.hub.sweep();
  }, 15_000);

  const shutdown = () => {
    log('Shutting down');
    clearInterval(sweep);
    void Promise.allSettled([cp.http.close(), bot.client.destroy(), close()]).then(() =>
      process.exit(0),
    );
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((error: unknown) => {
  const hint = describeDiscordStartupError(error);
  if (hint) log(hint);
  else log('fatal', error);
  process.exit(1);
});
