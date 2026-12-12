import { sql } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

/** A Discord server (guild) that uses the bot. */
export const guilds = pgTable('guilds', {
  id: text('id').primaryKey(),
  notificationChannelId: text('notification_channel_id'),
  createdAt: createdAt(),
});

/** Discord role → permission level mapping set with /permissions. */
export const rolePermissions = pgTable(
  'role_permissions',
  {
    guildId: text('guild_id')
      .notNull()
      .references(() => guilds.id, { onDelete: 'cascade' }),
    roleId: text('role_id').notNull(),
    level: text('level', { enum: ['player', 'operator', 'admin'] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.roleId] })],
);

/** The machine a server runs on. One per guild in the MVP. */
export const hosts = pgTable('hosts', {
  id: uuid('id').primaryKey().defaultRandom(),
  guildId: text('guild_id')
    .notNull()
    .unique()
    .references(() => guilds.id, { onDelete: 'cascade' }),
  provider: text('provider', { enum: ['self', 'aws'] }).notNull(),
  owner: text('owner', { enum: ['user', 'platform'] }).notNull(),
  createdAt: createdAt(),
});

/** The paired agent on a host. Only the SHA-256 of its token is stored. */
export const agents = pgTable('agents', {
  id: uuid('id').primaryKey().defaultRandom(),
  hostId: uuid('host_id')
    .notNull()
    .unique()
    .references(() => hosts.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  agentVersion: text('agent_version'),
  protocolVersion: integer('protocol_version'),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/** The Minecraft server for a guild, including its config document. */
export const servers = pgTable('servers', {
  id: uuid('id').primaryKey().defaultRandom(),
  guildId: text('guild_id')
    .notNull()
    .unique()
    .references(() => guilds.id, { onDelete: 'cascade' }),
  hostId: uuid('host_id').references(() => hosts.id, { onDelete: 'set null' }),
  config: jsonb('config').notNull(),
  configVersion: integer('config_version').notNull().default(1),
  appliedVersion: integer('applied_version').notNull().default(0),
  state: text('state', {
    enum: ['stopped', 'starting', 'ready', 'stopping', 'backing_up'],
  })
    .notNull()
    .default('stopped'),
  eulaAcceptedAt: timestamp('eula_accepted_at', { withTimezone: true }),
  eulaAcceptedBy: text('eula_accepted_by'),
  createdAt: createdAt(),
});

/** One-time codes for pairing an agent. Only the SHA-256 is stored. */
export const pairingCodes = pgTable('pairing_codes', {
  codeHash: text('code_hash').primaryKey(),
  guildId: text('guild_id')
    .notNull()
    .references(() => guilds.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/** Who did what, for admin actions and anything destructive. */
export const auditLog = pgTable('audit_log', {
  id: uuid('id').primaryKey().defaultRandom(),
  guildId: text('guild_id').notNull(),
  actorId: text('actor_id').notNull(),
  action: text('action').notNull(),
  detail: jsonb('detail')
    .notNull()
    .default(sql`'{}'::jsonb`),
  ok: boolean('ok').notNull(),
  createdAt: createdAt(),
});
