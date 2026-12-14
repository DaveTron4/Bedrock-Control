# 7. Public control plane through Cloudflare Tunnel

- **Status:** Accepted
- **Date:** 2026-12-14

## Context

After M2 the bot ran on a Raspberry Pi and accepted agents only from the home network or Tailscale. People outside the household, such as beta testers and future customers, must be able to pair their own machines, so agents need to reach the control plane over the internet. We have no static IP, don't want to open ports on a home router, and want to keep costs near zero until there are paying users.

## Decision

1. **The control plane gets a public HTTPS hostname through a Cloudflare Tunnel.** `cloudflared` runs as an optional service (profile `tunnel`) in `deploy/control-plane`. It holds an outgoing connection to Cloudflare, so no inbound port is opened and the home IP stays hidden. TLS ends at Cloudflare. Agents use `https://…` and the agent derives `wss://…/agent` for the WebSocket, which Cloudflare proxies.
2. **The bot trusts `CF-Connecting-IP` only when `TRUST_PROXY=cloudflare`.** Behind the tunnel every request comes from the `cloudflared` container, so per-IP rate limits on `/pair` and `/agent` need the visitor's real address. Trusting the header is only safe when the port can't be reached any other way, so the guide also sets `BIND_ADDRESS=127.0.0.1`.
3. **`/setup start` hands out a ready-made `compose.yaml`**, with the control-plane URL, pairing code and agent image filled in. Users no longer need access to the (private) repository, and the agent image is published publicly. A test keeps the generated file in step with `deploy/agent/compose.yaml`.
4. **`/setup reset` unlinks a host.** It deletes the host row, so the agent's token stops working, and closes the agent's socket with 4001.

## Consequences

- Any machine with Docker can pair with the bot from anywhere. Tailscale is no longer needed for agents.
- Cloudflare is now in the path between agents and the bot, and we depend on a domain on Cloudflare.
- The Pi stays a single point of failure (home power and internet). That's acceptable for a beta. For paying customers the same compose bundle moves to a small VM, where Cloudflare Tunnel or a reverse proxy with TLS can serve the same hostname. Agents keep working because only DNS changes.
- The compiled agent image is public. It contains no secrets: each agent's token is created at pairing time and stored on the user's machine.
