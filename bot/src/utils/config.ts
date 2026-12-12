/**
 * Centralized configuration for Bedrock Control bot
 */

export const CONFIG = {
  // AWS EC2 Configuration
  aws: {
    region: process.env.AWS_REGION || 'us-east-1',
    instanceId: process.env.EC2_INSTANCE_ID,
  },

  // Discord Configuration
  discord: {
    token: process.env.DISCORD_TOKEN,
    clientId: process.env.DISCORD_CLIENT_ID,
    guildId: process.env.DISCORD_GUILD_ID, // Optional: for dev server
    channelId: process.env.DISCORD_CHANNEL_ID, // Required: for bot notifications
  },

  // RCON Configuration (Minecraft remote console)
  rcon: {
    host: process.env.RCON_HOST || process.env.EC2_HOST || 'localhost',
    port: parseInt(process.env.RCON_PORT || '25575', 10),
    password: process.env.RCON_PASSWORD || '',
    timeout: parseInt(process.env.RCON_TIMEOUT_MS || '5000', 10),
  },

  // Shared secret the Lambda janitor must send to POST /notify
  notify: {
    secret: process.env.BOT_NOTIFY_SECRET || '',
  },

  // Bot Configuration
  bot: {
    prefix: '/',
    version: '1.0.0',
  },
};

// Validate required environment variables
export function validateConfig(): void {
  if (!CONFIG.discord.token) {
    throw new Error('DISCORD_TOKEN environment variable is required');
  }
  if (!CONFIG.discord.clientId) {
    throw new Error('DISCORD_CLIENT_ID environment variable is required');
  }
  if (!CONFIG.aws.instanceId) {
    throw new Error('EC2_INSTANCE_ID environment variable is required');
  }
  // RCON is reachable over the network, so an empty password is never acceptable
  if (!CONFIG.rcon.password) {
    throw new Error('RCON_PASSWORD environment variable is required');
  }
}
