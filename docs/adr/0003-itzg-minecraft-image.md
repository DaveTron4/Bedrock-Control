# 3. Run Minecraft with the itzg/minecraft-server image

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

The class project built a custom Forge 1.20.1 image with mods and config baked in. Every change meant a rebuild, and player lists were lost when the container was recreated.

## Decision

Use [`itzg/minecraft-server`](https://github.com/itzg/docker-minecraft-server). It's open source (Apache-2.0) and widely used. Loader, version, Modrinth and CurseForge mods, MOTD, whitelist and other `server.properties` keys are all set through environment variables. `@craftctl/config` renders our config document into those variables. All server data lives on a host volume.

## Consequences

- We support vanilla, Paper, Fabric, Forge and NeoForge without maintaining images.
- We depend on a third-party image. Pin image versions, and add new versions only after the e2e suite passes on them.
- Server jars are downloaded on the user's host, so we never redistribute Mojang files. The user accepts the EULA in `/setup`.
