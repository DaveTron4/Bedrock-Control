<div align="center">
  <img src="./img/server-icon.jpg" alt="" width="80" height="80">

# craftctl

**On-demand Minecraft servers you control from Discord, on your own cloud or your own machine. You only pay while you play.**

[![CI](https://github.com/DaveTron4/Bedrock-Control/actions/workflows/ci.yml/badge.svg)](https://github.com/DaveTron4/Bedrock-Control/actions/workflows/ci.yml)

</div>

> `craftctl` is a working name. This project grew out of
> [Bedrock Control](legacy/README.md), a class project that still runs from `legacy/`
> while the platform is rebuilt here.

## What it does

- **Anyone in your Discord can start the server.** `/server start` boots it, so nobody has to be the person who leaves a PC on.
- **It shuts itself down.** After 30 idle minutes (you can change this), the server saves, backs up and powers off, so you aren't billed for an empty server.
- **You manage everything from Discord:** version, loader (Paper, Fabric, Forge, NeoForge), mods, worlds and seeds, whitelist, bans, icon, MOTD and backups.
- **Your server, your account.** It runs in your own AWS account or on your own machine, and you can still change anything by hand.

## Repository layout

| Path                  | What                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `apps/control-plane`  | Discord bot, agent hub, core services                                                                              |
| `apps/agent`          | Runs on your host: Minecraft container, idle shutdown, backups                                                     |
| `packages/protocol`   | Agent ↔ control-plane message schemas                                                                              |
| `packages/config`     | Server config schema and itzg renderer                                                                             |
| `packages/providers`  | Host adapters (AWS, self-managed)                                                                                  |
| `packages/db`         | Postgres schema and migrations                                                                                     |
| `packages/test-utils` | Fake RCON server and other test helpers                                                                            |
| `docs/`               | [Architecture](docs/architecture.md), [commands](docs/commands.md), [protocol](docs/protocol.md), [ADRs](docs/adr) |
| `legacy/`             | The original class project (still deployed)                                                                        |

## Development

Requires Node 22 and pnpm (`corepack enable`).

```bash
pnpm install
pnpm check      # lint, format check, typecheck, tests with coverage, build
pnpm test       # tests only
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the workflow and [docs/architecture.md](docs/architecture.md) for the milestones.
