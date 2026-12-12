# 6. Staging on a Raspberry Pi with GHCR images; players join through playit.gg

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

M2 is done when a friend group plays through a bot that is always online. The bot ran on a laptop, which is off half the time, and friends outside the home network couldn't reach the Minecraft server. We have a Raspberry Pi, no domain, and want to keep costs at zero. The Minecraft host may change (laptop, gaming PC or the Pi), so the solution can't assume one machine.

## Decision

1. **Images:** CI builds both images for `linux/amd64` and `linux/arm64` and pushes them to GHCR on every push to `main` (`edge`, `sha-<short>`), plus `<version>` and `stable` on releases. Publishing runs in the release workflow, because a tag that release-please creates with `GITHUB_TOKEN` can't trigger another workflow.
2. **Bot host:** the Pi runs `deploy/control-plane` (Postgres, the control plane and a nightly `pg_dump`). A cron job runs `deploy/update.sh` (`compose pull` + `up -d`) every 15 minutes. We don't use Watchtower: the original project is no longer maintained, and a few-line script is easier to understand and debug.
3. **Agent → bot:** agents on the home network connect to `http://<Pi LAN IP>:8080`. Agents elsewhere use Tailscale. The bot isn't exposed to the internet yet; public HTTPS (Cloudflare Tunnel or a VM with TLS) comes with M3/M5, when hosts we don't control connect.
4. **Players → Minecraft:** a playit.gg tunnel on the Minecraft host (Docker container on Linux, the native app on Windows/macOS). No port forwarding, no exposed home IP, and the address survives IP changes.
5. **Join address in the protocol:** the agent sends an optional `joinAddress` in `hello` (from `MC_PUBLIC_ADDRESS`), and Discord shows it. The address belongs to the host, not the bot: each host has its own tunnel, and moving Minecraft to another machine must not need a bot config change. It is an optional field, so the protocol stays at v1.

## Consequences

- The Pi needs a `read:packages` token while the repository (and so its packages) is private.
- Updates reach the Pi within about 15 minutes of a merge, without any inbound access to it.
- playit.gg is a third party in the player path. Its free plan has bandwidth and region limits; if it becomes a problem, port forwarding or a paid tunnel can replace it without code changes (only `MC_PUBLIC_ADDRESS` changes).
- An agent outside the home network requires Tailscale until the bot gets a public HTTPS endpoint.
