# Architecture

> Working name: **craftctl**. The brand is chosen before launch.

craftctl lets a group of friends run a low-cost Minecraft Java server on **their own** cloud account or machine, and control everything from Discord. The server only runs while people are playing: it starts on `/server start` and stops itself after it has been idle for a set time.

## Components

```mermaid
flowchart LR
  subgraph Discord
    U[Players and admins]
  end

  subgraph CP[Control plane · one Node process]
    D[discord/<br/>slash commands]
    C[core/<br/>services]
    H[hub/<br/>agent WebSocket hub]
    P[providers/<br/>aws · self]
    N[dns/]
  end

  DB[(Postgres)]
  CF[Cloudflare DNS]

  subgraph Host[Customer host · AWS EC2 / home PC / VPS]
    A[agent container]
    M[minecraft container<br/>itzg/minecraft-server]
    S[(backups<br/>user's S3 / local disk)]
  end

  U <--> D --> C
  C --> DB
  C --> H
  C --> P
  C --> N --> CF
  A -- outbound WSS --> H
  A -- Docker API --> M
  A -- RCON on private docker network --> M
  A --> S
  P -. start/stop instance .-> Host
```

| Component             | Location                         | Responsibility                                                                                        |
| --------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `apps/control-plane`  | Your Pi (dev) or a ~$5 VM (prod) | Discord bot, agent hub, core services, provider adapters, DNS                                         |
| `apps/agent`          | Each customer host               | Runs Minecraft from the config document, idle shutdown, backups, reports state                        |
| `packages/protocol`   | Shared                           | Zod schemas for every agent ↔ control-plane message                                                   |
| `packages/config`     | Shared                           | Server config schema, defaults, renderer to itzg env vars                                             |
| `packages/providers`  | Control plane                    | `ProviderAdapter` with `powerOn`, `powerOff` and `status`, implemented for AWS and self-managed hosts |
| `packages/db`         | Control plane                    | Drizzle schema, migrations, repositories                                                              |
| `packages/test-utils` | Tests                            | Fake RCON server, fake command context                                                                |

## Principles

1. **Agents connect out to the control plane.** The control plane never opens a connection to a customer machine, so hosts behind home routers work and the only public port is 25565.
2. **The agent is the same on every host.** Supporting a new provider means implementing only `powerOn`, `powerOff` and `status`.
3. **Config is a versioned document.** Discord commands edit a validated JSON document. The agent renders it into env vars for the `itzg/minecraft-server` image. Keys the user marks unmanaged are never touched, so technical users can still edit by hand.
4. **Idle shutdown runs on the agent.** It keeps working when the control plane is down. The timer lives in memory, so every boot starts fresh.
5. **Every host has an `owner` (`user` or `platform`).** A future managed tier is just hosts that we own. There's no second system.

## Data model

| Table               | Key fields                                                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `guilds`            | Discord guild id, plan tier, notification channel, timezone                                                        |
| `role_permissions`  | guild, Discord role id, level (`player` / `operator` / `admin`)                                                    |
| `hosts`             | provider (`aws` / `self`), owner (`user` / `platform`), encrypted `credentials_ref`, region and instance id, state |
| `agents`            | host, token hash, agent version, protocol version, last seen, public IP                                            |
| `servers`           | guild, host, slug, config document (jsonb), `config_version`, `applied_version`, state, active world               |
| `worlds`, `backups` | server, storage key, size, created_at, kind (`auto` / `manual` / `pre-restore`)                                    |
| `pairing_codes`     | one-time code, expiry, guild                                                                                       |
| `audit_log`         | actor, command, change, result, timestamp                                                                          |

## Flows

### Pairing a self-managed host

```mermaid
sequenceDiagram
  actor Admin
  participant Bot as Control plane
  participant Agent
  Admin->>Bot: /setup → "My own machine"
  Bot-->>Admin: one-time code (15 min) + docker run command
  Admin->>Agent: docker run … --pair CODE
  Agent->>Bot: exchange CODE
  Bot-->>Agent: long-lived token (stored hashed)
  Agent->>Bot: hello (version, capabilities)
  Bot-->>Admin: ✅ Host connected
```

### Pairing an AWS host

1. `/setup` → **AWS** returns a CloudFormation quick-create link with the pairing code and an ExternalId already filled in.
2. The stack creates:
   - the EC2 instance (shutdown behaviour set to _stop_)
   - an S3 bucket for backups
   - a security group that only allows 25565
   - an instance role
   - a role the control plane can assume (with the ExternalId) that can only start, stop and describe instances tagged with this host's id.
3. The instance's startup script installs Docker and runs the agent with the pairing code.

### Start

```mermaid
sequenceDiagram
  actor User
  participant Bot as Control plane
  participant Prov as Provider
  participant Agent
  participant MC as Minecraft
  User->>Bot: /server start
  Bot->>Bot: permission check (player)
  Bot->>Prov: powerOn()
  Agent->>Bot: hello
  Bot->>Agent: apply_config(v) then start
  Agent->>MC: create/start container
  Agent->>Bot: state=starting … state=ready (RCON answers + "Done")
  Bot->>Bot: update DNS to host IP
  Bot-->>User: ✅ Ready at <slug>.play.<domain>
```

### Stop (manual or idle)

1. On `/server stop`, or when the agent's idle timer expires, the agent warns players in game and posts to Discord.
2. It runs `save-all flush`, stops the container, uploads a backup, then reports the result.
3. The host powers off: `shutdown -h` on AWS, which stops the instance. On a self-managed host only the container stops.

### Config change

1. A command edits the document and increments `config_version`.
2. If the server is running, the change is sent with `apply_config`. Changes that need a restart show as _pending_, with **Restart now** and **Apply on next start** buttons.
3. The agent applies `config_version` and reports `applied_version`.

## Security

- Agent tokens are stored hashed. Agents only connect over WSS. Pairing codes are single-use and expire after 15 minutes.
- We never store cloud credentials. We assume the customer's role with an ExternalId, scoped to its own tagged instance.
- Stored references are encrypted at rest (libsodium secretbox, with the key from the environment).
- RCON never leaves the Docker network. `/server command` is admin-only, filtered by a blocklist, and written to the audit log.
- Permission levels are enforced in `core/` (see `apps/control-plane/src/core/permissions.ts`), not only through Discord's default command permissions. Commands are rate-limited per guild.

## Tech stack

Node 22 LTS, strict TypeScript, pnpm workspaces with Turborepo, discord.js v14, Fastify and `ws`, Zod, Drizzle and Postgres 16, pino, Vitest, Testcontainers, dockerode, rcon-client, AWS SDK v3, MinIO for local S3, and `itzg/minecraft-server`.

## Environments

| Env        | Control plane                                                                                                                                                                                              | Discord app                           | Images                                          |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------- |
| Local      | `compose.yaml`, see [local-dev.md](local-dev.md)                                                                                                                                                           | your personal test app                | built locally                                   |
| Staging    | Raspberry Pi, `deploy/control-plane` + cron `update.sh` pulls `:edge`, public through Cloudflare Tunnel ([ADR-0007](adr/0007-public-control-plane-cloudflare-tunnel.md)), see [deploy-pi.md](deploy-pi.md) | `craftctl-dev`, guild-scoped commands | `:edge` on each merge to `main` (amd64 + arm64) |
| Production | ~$5 VM, deploy needs manual approval                                                                                                                                                                       | production app, global commands       | `:vX.Y.Z` / `:stable` from release-please       |

## Milestones

✅ done · 🟡 in progress. The local slice of M1 and M2 runs end to end on one machine ([local-dev.md](local-dev.md)); The staging setup (bot on a Raspberry Pi, agent on any machine, players through playit.gg) is in [deploy-pi.md](deploy-pi.md) and [agent-host.md](agent-host.md). M2 is done once a friend group has played through the staging bot.

| #   | Milestone                                                                                                                   | Done when                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| M0  | ✅ Foundation: monorepo, CI, docs, ADRs; the class-project code retired                                                     | CI passes on a PR                                                          |
| M1  | ✅ Agent and config: renderer, protocol, Docker/RCON/idle/backup, dev compose stack                                         | Agent runs Minecraft locally from a config file; idle stop and backup work |
| M2  | 🟡 Control plane core: DB, hub, pairing, self-managed provider, `/setup`, `/server`, `/permissions`, `/settings`, audit log | Friend group plays through the staging bot on a self-managed agent         |
| M3  | AWS: adapter, CloudFormation, DNS, onboarding docs                                                                          | One-click AWS setup works end to end in a fresh account                    |
| M4  | Full config: `/config`, `/mods`, `/modpack`, `/world`, `/backup`, `/players`                                                | All MVP commands are tested                                                |
| M5  | Beta hardening: metrics, error reporting, rate limits, runbooks, terms and privacy policy, private beta                     | 5–10 groups, 2 weeks, no data loss                                         |
| M6  | Monetization: free/Pro gate, payments, `/billing`                                                                           | First paid subscription                                                    |
