import { DEFAULT_CONFIG, parseServerConfig, type ServerConfig } from '@craftctl/config';
import { and, eq, gt, isNull } from 'drizzle-orm';
import type { Database } from './client.js';
import {
  agents,
  auditLog,
  guilds,
  hosts,
  pairingCodes,
  rolePermissions,
  servers,
} from './schema.js';
import { generatePairingCode, generateToken, normalizePairingCode, sha256 } from './secrets.js';

export type PermissionLevel = 'player' | 'operator' | 'admin';
export type ServerState = 'stopped' | 'starting' | 'ready' | 'stopping' | 'backing_up';

export const PAIRING_CODE_TTL_MS = 15 * 60_000;

export interface ServerRecord {
  id: string;
  guildId: string;
  hostId: string | null;
  config: ServerConfig;
  configVersion: number;
  appliedVersion: number;
  state: ServerState;
  eulaAccepted: boolean;
}

export interface AgentRecord {
  agentId: string;
  hostId: string;
  guildId: string;
}

export interface AgentStatus {
  agentVersion: string | null;
  lastSeenAt: Date | null;
}

export interface AuditEntry {
  guildId: string;
  actorId: string;
  action: string;
  detail?: Record<string, unknown>;
  ok: boolean;
}

type ServerRow = typeof servers.$inferSelect;

function toServerRecord(row: ServerRow): ServerRecord {
  return {
    id: row.id,
    guildId: row.guildId,
    hostId: row.hostId,
    // Validate on every read: the DB is a process boundary
    config: parseServerConfig(row.config),
    configVersion: row.configVersion,
    appliedVersion: row.appliedVersion,
    state: row.state,
    eulaAccepted: row.eulaAcceptedAt !== null,
  };
}

/** All database access for the control plane. */
export class Repository {
  constructor(private readonly db: Database) {}

  // ── Guilds ────────────────────────────────────────────────────────────────

  async ensureGuild(guildId: string): Promise<void> {
    await this.db.insert(guilds).values({ id: guildId }).onConflictDoNothing();
  }

  async setNotificationChannel(guildId: string, channelId: string): Promise<void> {
    await this.ensureGuild(guildId);
    await this.db
      .update(guilds)
      .set({ notificationChannelId: channelId })
      .where(eq(guilds.id, guildId));
  }

  async getNotificationChannel(guildId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ channelId: guilds.notificationChannelId })
      .from(guilds)
      .where(eq(guilds.id, guildId));
    return row?.channelId ?? null;
  }

  // ── Permissions ───────────────────────────────────────────────────────────

  async getRoleLevels(guildId: string): Promise<Map<string, PermissionLevel>> {
    const rows = await this.db
      .select()
      .from(rolePermissions)
      .where(eq(rolePermissions.guildId, guildId));
    return new Map(rows.map((r) => [r.roleId, r.level]));
  }

  async setRoleLevel(guildId: string, roleId: string, level: PermissionLevel): Promise<void> {
    await this.ensureGuild(guildId);
    if (level === 'player') {
      // "player" is the default, so store nothing
      await this.db
        .delete(rolePermissions)
        .where(and(eq(rolePermissions.guildId, guildId), eq(rolePermissions.roleId, roleId)));
      return;
    }
    await this.db
      .insert(rolePermissions)
      .values({ guildId, roleId, level })
      .onConflictDoUpdate({
        target: [rolePermissions.guildId, rolePermissions.roleId],
        set: { level },
      });
  }

  // ── Servers ───────────────────────────────────────────────────────────────

  /** Create the guild's server on first EULA acceptance; later calls keep the existing config. */
  async acceptEula(guildId: string, actorId: string, now = new Date()): Promise<ServerRecord> {
    await this.ensureGuild(guildId);
    await this.db
      .insert(servers)
      .values({ guildId, config: DEFAULT_CONFIG, eulaAcceptedAt: now, eulaAcceptedBy: actorId })
      .onConflictDoUpdate({
        target: servers.guildId,
        set: { eulaAcceptedAt: now, eulaAcceptedBy: actorId },
      });
    const server = await this.getServer(guildId);
    if (!server) throw new Error('server row missing after upsert');
    return server;
  }

  async getServer(guildId: string): Promise<ServerRecord | null> {
    const [row] = await this.db.select().from(servers).where(eq(servers.guildId, guildId));
    return row ? toServerRecord(row) : null;
  }

  async getServerByHost(hostId: string): Promise<ServerRecord | null> {
    const [row] = await this.db.select().from(servers).where(eq(servers.hostId, hostId));
    return row ? toServerRecord(row) : null;
  }

  /**
   * Apply `change` to the guild's config, validate the result and bump the
   * version. Throws a ZodError if the change produces an invalid config.
   */
  async updateConfig(
    guildId: string,
    change: (config: ServerConfig) => ServerConfig,
  ): Promise<ServerRecord> {
    return this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(servers)
        .where(eq(servers.guildId, guildId))
        .for('update');
      if (!row) throw new Error('No server for this guild');
      const next = parseServerConfig(change(parseServerConfig(row.config)));
      const [updated] = await tx
        .update(servers)
        .set({ config: next, configVersion: row.configVersion + 1 })
        .where(eq(servers.id, row.id))
        .returning();
      if (!updated) throw new Error('server row missing after update');
      return toServerRecord(updated);
    });
  }

  async markConfigApplied(serverId: string, version: number): Promise<void> {
    await this.db.update(servers).set({ appliedVersion: version }).where(eq(servers.id, serverId));
  }

  async setServerStateByHost(hostId: string, state: ServerState): Promise<void> {
    await this.db.update(servers).set({ state }).where(eq(servers.hostId, hostId));
  }

  // ── Pairing ───────────────────────────────────────────────────────────────

  /** Issue a new one-time code for the guild, invalidating any earlier unused codes. */
  async createPairingCode(guildId: string, now = new Date()): Promise<string> {
    await this.ensureGuild(guildId);
    const code = generatePairingCode();
    await this.db.transaction(async (tx) => {
      await tx
        .delete(pairingCodes)
        .where(and(eq(pairingCodes.guildId, guildId), isNull(pairingCodes.usedAt)));
      await tx.insert(pairingCodes).values({
        codeHash: sha256(code),
        guildId,
        expiresAt: new Date(now.getTime() + PAIRING_CODE_TTL_MS),
      });
    });
    return code;
  }

  /**
   * Exchange a valid, unused, unexpired code for a new agent token. Replaces
   * any previous agent for the guild's host. Returns null for a bad code.
   */
  async redeemPairingCode(
    code: string,
    agentVersion: string,
    now = new Date(),
  ): Promise<{ token: string; hostId: string; guildId: string } | null> {
    const codeHash = sha256(normalizePairingCode(code));
    return this.db.transaction(async (tx) => {
      const [used] = await tx
        .update(pairingCodes)
        .set({ usedAt: now })
        .where(
          and(
            eq(pairingCodes.codeHash, codeHash),
            isNull(pairingCodes.usedAt),
            gt(pairingCodes.expiresAt, now),
          ),
        )
        .returning({ guildId: pairingCodes.guildId });
      if (!used) return null;
      const { guildId } = used;

      await tx
        .insert(hosts)
        .values({ guildId, provider: 'self', owner: 'user' })
        .onConflictDoNothing({ target: hosts.guildId });
      const [host] = await tx
        .select({ id: hosts.id })
        .from(hosts)
        .where(eq(hosts.guildId, guildId));
      if (!host) throw new Error('host row missing after upsert');

      const token = generateToken();
      await tx.delete(agents).where(eq(agents.hostId, host.id));
      await tx.insert(agents).values({ hostId: host.id, tokenHash: sha256(token), agentVersion });
      // The new agent hasn't applied anything yet
      await tx
        .update(servers)
        .set({ hostId: host.id, appliedVersion: 0, state: 'stopped' })
        .where(eq(servers.guildId, guildId));

      return { token, hostId: host.id, guildId };
    });
  }

  /**
   * Unlink the guild's host: its agent's token stops working. The server keeps
   * its config and EULA acceptance. Returns the removed host's id, or null.
   */
  async unpairHost(guildId: string): Promise<string | null> {
    return this.db.transaction(async (tx) => {
      const [host] = await tx
        .delete(hosts)
        .where(eq(hosts.guildId, guildId))
        .returning({ id: hosts.id });
      if (!host) return null;
      await tx
        .update(servers)
        .set({ hostId: null, appliedVersion: 0, state: 'stopped' })
        .where(eq(servers.guildId, guildId));
      return host.id;
    });
  }

  async findAgentByToken(token: string): Promise<AgentRecord | null> {
    const [row] = await this.db
      .select({ agentId: agents.id, hostId: agents.hostId, guildId: hosts.guildId })
      .from(agents)
      .innerJoin(hosts, eq(agents.hostId, hosts.id))
      .where(eq(agents.tokenHash, sha256(token)));
    return row ?? null;
  }

  async touchAgent(
    agentId: string,
    info: { agentVersion?: string; protocolVersion?: number },
    now = new Date(),
  ): Promise<void> {
    await this.db
      .update(agents)
      .set({ ...info, lastSeenAt: now })
      .where(eq(agents.id, agentId));
  }

  async getAgentStatus(guildId: string): Promise<AgentStatus | null> {
    const [row] = await this.db
      .select({ agentVersion: agents.agentVersion, lastSeenAt: agents.lastSeenAt })
      .from(agents)
      .innerJoin(hosts, eq(agents.hostId, hosts.id))
      .where(eq(hosts.guildId, guildId));
    return row ?? null;
  }

  // ── Audit ─────────────────────────────────────────────────────────────────

  async audit(entry: AuditEntry): Promise<void> {
    await this.db.insert(auditLog).values({ ...entry, detail: entry.detail ?? {} });
  }

  async listAudit(guildId: string): Promise<AuditEntry[]> {
    const rows = await this.db.select().from(auditLog).where(eq(auditLog.guildId, guildId));
    return rows.map(({ guildId: g, actorId, action, detail, ok }) => ({
      guildId: g,
      actorId,
      action,
      detail: detail as Record<string, unknown>,
      ok,
    }));
  }
}
