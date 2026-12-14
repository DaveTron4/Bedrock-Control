import type { Services } from '../discord/registry.js';
import type { Harness } from './harness.js';

export function servicesFor(h: Harness): Services {
  return {
    repo: h.repo,
    servers: h.service,
    agentControlPlaneUrl: 'http://control-plane:8080',
    connectAddress: 'localhost',
    agentImage: 'ghcr.io/owner/craftctl-agent:stable',
  };
}
