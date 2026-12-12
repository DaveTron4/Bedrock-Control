import { Repository } from '@craftctl/db';
import { createTestDatabase } from '@craftctl/db/testing';
import { ServerService } from '../core/server-service.js';
import { AgentHub, type AgentInfo } from '../hub/agent-hub.js';
import { FakeAgent } from '../hub/fake-agent.js';

export const GUILD = 'guild-1';

/** A control plane with a real (PGlite) database, a hub and no Discord. */
export async function createHarness() {
  const { db, close } = await createTestDatabase();
  const repo = new Repository(db);
  const hub = new AgentHub();
  const service = new ServerService({ repo, hub, startTimeoutMs: 1000, stopTimeoutMs: 1000 });

  return {
    repo,
    hub,
    service,
    close,
    /** Accept the EULA for the guild (creates its server). */
    async setUpServer(guildId = GUILD) {
      return repo.acceptEula(guildId, 'admin');
    },
    /** Create the server, pair a host and connect a fake agent to it. */
    async pairAgent(guildId = GUILD, info: AgentInfo = {}) {
      await repo.acceptEula(guildId, 'admin');
      const code = await repo.createPairingCode(guildId);
      const paired = await repo.redeemPairingCode(code, '0.1.0');
      if (!paired) throw new Error('pairing failed');
      const agent = new FakeAgent(hub, paired.hostId).connect(info);
      return { agent, hostId: paired.hostId, token: paired.token };
    },
  };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;
