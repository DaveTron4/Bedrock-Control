# Agent ↔ control plane protocol

This page describes protocol **v1**. The schemas live in [`packages/protocol/src/messages.ts`](../packages/protocol/src/messages.ts), which is the source of truth.

## Transport

- The agent opens `wss://<control-plane>/agent` and authenticates with its token in the `Authorization: Bearer` header.
- Each frame is one JSON message, validated with Zod on both sides. Invalid frames are logged and dropped, and never crash the receiver (`parseAgentMessage` and `parseCommandMessage` never throw).
- Every message has an `id`. A `result` message echoes the `id` of the command it answers.
- The agent sends `heartbeat` every 20 seconds. After 3 missed heartbeats, the control plane marks the host unreachable.
- If the connection drops, the agent reconnects with exponential backoff and jitter, from 1 second up to 60 seconds.

## Versioning

- `hello.protocolVersion` must be between `MIN_SUPPORTED_PROTOCOL_VERSION` and `PROTOCOL_VERSION`, checked by `isProtocolSupported`. Otherwise the control plane closes the connection with code 4001, and the agent logs that it needs upgrading.
- **Additive changes**, such as a new optional field or a new message type the other side ignores, keep the version.
- **Breaking changes** bump `PROTOCOL_VERSION`. The minimum version is raised only after agents have had a release to upgrade.

## Messages: agent → control plane

| type        | Fields                                                                       | When                                  |
| ----------- | ---------------------------------------------------------------------------- | ------------------------------------- |
| `hello`     | `protocolVersion`, `agentVersion`, `capabilities[]`, `publicIp?`             | Right after connecting                |
| `heartbeat` | —                                                                            | Every 20 seconds                      |
| `state`     | `state` (`stopped` / `starting` / `ready` / `stopping` / `backing_up`)       | On every state change                 |
| `players`   | `online`, `max`, `names[]`                                                   | Every poll in which the count changed |
| `result`    | `ok`, `output?`, `error?`                                                    | Answer to a command                   |
| `event`     | `kind` (`idle_warning` / `idle_stop` / `crashed` / `backup_done`), `message` | Something to post in Discord          |

## Messages: control plane → agent

| type           | Fields                                    | Effect                                                              |
| -------------- | ----------------------------------------- | ------------------------------------------------------------------- |
| `apply_config` | `configVersion`, `config`, `eulaAccepted` | Store and render config. Takes effect now or on next start          |
| `start`        | —                                         | Create or start the Minecraft container                             |
| `stop`         | `warnSeconds` (0–300)                     | Warn, `save-all flush`, stop, back up                               |
| `restart`      | —                                         | Stop and start, applying pending config                             |
| `backup`       | —                                         | Back up now, without stopping                                       |
| `rcon`         | `command` (≤256 chars)                    | Run a console command. The control plane checks the blocklist first |
| `logs_tail`    | `lines` (1–500)                           | Return the last N log lines in `result.output`                      |

Planned for later versions: `restore` and `upgrade`. They'll be added as optional message types.

## Pairing

Pairing is plain HTTP, not WebSocket. The agent sends `POST /pair` with `{ "code": "ABCD-EFGH", "agentVersion": "…" }` and receives `{ "token": "…" }`. Codes are single-use and expire after 15 minutes. The control plane stores only SHA-256 hashes of codes and tokens.
