# Slash commands

This is the target command set. In M4 this page will be generated from the command registry in `apps/control-plane`, so it can't drift from the code.

## Permission levels

| Level            | Who                                                           |
| ---------------- | ------------------------------------------------------------- |
| **P — player**   | Everyone in the Discord server, unless the guild restricts it |
| **O — operator** | Roles mapped with `/permissions set <role> operator`          |
| **A — admin**    | Members with **Manage Server**, plus roles mapped to `admin`  |

Levels are resolved by `resolveLevel` in `apps/control-plane/src/core/permissions.ts`. Manage Server always counts as admin, so a guild can't lock itself out.

## Commands

The milestone column shows when each command ships. ✅ marks commands that are implemented.

### Setup and help

| Command            | Level | Behaviour                                                                                                                                                                                  | Milestone           |
| ------------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------- |
| `/help` ✅         | P     | Overview and links to docs                                                                                                                                                                 | M2                  |
| `/setup start` ✅  | A     | Accept the Minecraft EULA, then get a one-time pairing code and a ready-made `compose.yaml` for **your own machine** (AWS with a CloudFormation link in M3). Sets the notification channel | M2 (self), M3 (AWS) |
| `/setup status` ✅ | A     | Pairing and agent health                                                                                                                                                                   | M2                  |
| `/setup reset` ✅  | A     | Unlink the host, with a confirmation button                                                                                                                                                | M2                  |

### Server lifecycle

| Command                    | Level | Behaviour                                                                                                                          | Milestone |
| -------------------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `/server start` ✅         | P     | Live progress embed. Shows the host's join address once the server is ready                                                        | M2        |
| `/server stop` ✅          | O     | 30-second warning, save, backup, power off                                                                                         | M2        |
| `/server restart` ✅       | O     | Applies pending config                                                                                                             | M2        |
| `/server status` ✅        | P     | State, address, version and loader, players online, idle timer, uptime this month                                                  | M2        |
| `/server command <cmd>` ✅ | A     | Raw console command. Blocklist (`stop`, `op`, `deop`, including `execute … run` forms), output truncated, written to the audit log | M2        |
| `/server logs [lines]` ✅  | A     | Last N log lines, sent as a file                                                                                                   | M2        |

### Configuration

| Command                                                       | Level | Behaviour                                                                               | Milestone |
| ------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------- | --------- |
| `/config show` ✅                                             | O     | Current config, and whether changes have reached the host                               | M2        |
| `/config version <ver>` ✅                                    | A     | `latest` or a release. Autocomplete from the Mojang manifest and a mod check come in M4 | M2        |
| `/config loader <vanilla\|paper\|fabric\|forge\|neoforge>` ✅ | A     | Choice list                                                                             | M2        |
| `/config motd <text>` ✅                                      | A     | Server list message                                                                     | M2        |
| `/config icon <attachment>`                                   | A     | Resized to a 64×64 PNG                                                                  | M4        |
| `/config gameplay`                                            | A     | Modal: difficulty, gamemode, PvP, hardcore, max players, view distance                  | M4        |
| `/config property set\|get\|list`                             | A     | Allowlisted `server.properties` keys only                                               | M4        |
| `/config memory <GB>` ✅                                      | A     | 1–32 GB. Checking against the host's RAM comes in M4                                    | M2        |
| `/config unmanage <key>` / `/config manage <key>`             | A     | Hand a setting over to manual editing on the host, or take it back                      | M4        |

### Mods

| Command                                              | Level | Behaviour                                       | Milestone |
| ---------------------------------------------------- | ----- | ----------------------------------------------- | --------- |
| `/mods search <query>`                               | O     | Modrinth search, filtered by loader and version | M4        |
| `/mods add <mod>`                                    | A     | Autocomplete. The image resolves dependencies   | M4        |
| `/mods remove <mod>` / `/mods list` / `/mods update` | A     | —                                               | M4        |
| `/modpack set <pack>` / `/modpack clear`             | A     | Modrinth modpacks. CurseForge later             | M4        |

### Worlds and backups

| Command                              | Level | Behaviour                                              | Milestone |
| ------------------------------------ | ----- | ------------------------------------------------------ | --------- |
| `/world list`                        | O     | Worlds, with the active one marked                     | M4        |
| `/world create <name> [seed] [type]` | A     | Type is normal, flat, amplified or large biomes        | M4        |
| `/world switch <name>`               | A     | Confirmation button                                    | M4        |
| `/world delete <name>`               | A     | Confirmation button. A backup is taken first           | M4        |
| `/world download`                    | A     | Pre-signed link to the latest backup                   | M4        |
| `/world upload`                      | A     | Import an existing world                               | Later     |
| `/backup now` / `/backup list`       | O     | —                                                      | M4        |
| `/backup restore <id>`               | A     | Takes an automatic `pre-restore` backup, then restores | M4        |
| `/backup schedule`                   | A     | Periodic backups while running (Pro)                   | M6        |

### Players

| Command                                     | Level | Behaviour                                                                            | Milestone |
| ------------------------------------------- | ----- | ------------------------------------------------------------------------------------ | --------- |
| `/players list` ✅                          | P     | Who's online                                                                         | M2        |
| `/players whitelist add\|remove\|list` ✅   | O     | Applied live while the server runs. `on\|off` and a Mojang username check come in M4 | M2        |
| `/players ban\|unban\|kick <name> [reason]` | O     | —                                                                                    | M4        |
| `/players op\|deop <name>`                  | A     | —                                                                                    | M4        |

### Settings, permissions and billing

| Command                                                | Level | Behaviour                      | Milestone |
| ------------------------------------------------------ | ----- | ------------------------------ | --------- |
| `/settings idle-timeout <minutes>` ✅                  | A     | 5–120 minutes, default 30      | M2        |
| `/settings channel <#channel>` ✅                      | A     | Where notifications go         | M2        |
| `/settings timezone <tz>`                              | A     | Used in messages and schedules | M2        |
| `/permissions set <role> <player\|operator\|admin>` ✅ | A     | —                              | M2        |
| `/permissions list` ✅ / `/permissions reset`          | A     | —                              | M2        |
| `/billing status` / `/billing upgrade`                 | A     | Plan and payment               | M6        |

## Implementation rules

- Handlers receive a `CommandContext` (user, member level, guild, reply helpers), never the raw discord.js interaction. Every handler is unit-tested with the fake context from `@craftctl/test-utils`.
- One registry defines each command's builder, required level and handler. It generates both the Discord registration JSON and this page.
- Destructive actions (`stop`, `reset`, `world delete`, `backup restore`) need a confirmation button and are written to the audit log.
- Replies use embeds and stay under Discord's limits. Use `truncate` from `core/blocklist.ts` for any free-form output.
