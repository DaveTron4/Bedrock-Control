import type { Repository } from '@craftctl/db';
import { createEventHandler, type Notifier } from './core/notifications.js';
import { ServerService } from './core/server-service.js';
import { ALL_COMMANDS } from './commands/index.js';
import { CommandRegistry, type Services } from './discord/registry.js';
import type { TrustProxy } from './http/client-ip.js';
import { buildHttpServer } from './http/server.js';
import { AgentHub } from './hub/agent-hub.js';

export interface ControlPlaneOptions {
  repo: Repository;
  notifier: Notifier;
  log: (message: string, error?: unknown) => void;
  agentControlPlaneUrl: string;
  connectAddress: string;
  agentImage: string;
  /** Which proxy fronts the HTTP server (for rate-limit client IPs). */
  trustProxy?: TrustProxy;
  /** For tests. */
  helloTimeoutMs?: number;
  heartbeatTimeoutMs?: number;
}

/** Wire the hub, services, command registry and HTTP server together. No Discord client here. */
export async function createControlPlane(options: ControlPlaneOptions) {
  const { repo, log } = options;
  const handleEvent = createEventHandler(repo, options.notifier);
  const report = (what: string) => (error: unknown) => {
    log(what, error);
  };

  // The hub calls back into the service, which needs the hub: wire it after construction
  let service: ServerService | null = null;
  const hub = new AgentHub({
    ...(options.heartbeatTimeoutMs === undefined
      ? {}
      : { heartbeatTimeoutMs: options.heartbeatTimeoutMs }),
    onState: (hostId, state) => {
      repo.setServerStateByHost(hostId, state).catch(report('Saving server state failed'));
    },
    onEvent: (hostId, event) => {
      handleEvent(hostId, event).catch(report('Sending a notification failed'));
    },
    onConnected: (hostId) => {
      service?.syncHost(hostId).catch(report('Sending config to a host failed'));
    },
  });
  service = new ServerService({ repo, hub, log });

  const services: Services = {
    repo,
    servers: service,
    agentControlPlaneUrl: options.agentControlPlaneUrl,
    connectAddress: options.connectAddress,
    agentImage: options.agentImage,
  };
  const registry = new CommandRegistry(ALL_COMMANDS, log);
  const http = await buildHttpServer({
    repo,
    hub,
    log,
    ...(options.trustProxy === undefined ? {} : { trustProxy: options.trustProxy }),
    ...(options.helloTimeoutMs === undefined ? {} : { helloTimeoutMs: options.helloTimeoutMs }),
  });

  return { hub, service, services, registry, http };
}

export type ControlPlane = Awaited<ReturnType<typeof createControlPlane>>;
