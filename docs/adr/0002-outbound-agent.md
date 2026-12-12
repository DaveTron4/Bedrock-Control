# 2. Agents connect out to the control plane

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The class project reached the server over public RCON (port 25575) from the bot and the Lambda. That meant an unencrypted admin port open to the internet. It also can't work for home machines behind NAT, or for other providers.

## Decision

An agent runs on every host and keeps an outbound WebSocket (WSS) connection to the control plane. Commands travel down that connection. RCON is only reachable on the host's private Docker network.

## Consequences

- Only port 25565 is public. Home machines work without port forwarding for the control channel (players still need to reach 25565, for example through a tunnel).
- The control plane must track connected agents and handle reconnects and heartbeats.
- Provider adapters shrink to power on, power off and status.
