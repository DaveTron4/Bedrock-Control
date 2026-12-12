# Run Minecraft on any machine (the agent)

The agent is a small container that runs on whatever machine hosts the Minecraft server. It connects **out** to the bot (on your Pi, see [deploy-pi.md](deploy-pi.md)), starts the Minecraft container when someone runs `/server start`, stops it when everyone has left, and makes backups. Nothing needs to connect in to it except Minecraft players, and they come through a playit.gg tunnel.

| Machine                    | Good for                                                                                           |
| -------------------------- | -------------------------------------------------------------------------------------------------- |
| Your laptop or a gaming PC | Best performance. Only available while the machine is on and awake.                                |
| The Pi (next to the bot)   | Always available. A Pi 5 with 8 GB handles vanilla or Paper for a few friends; avoid big modpacks. |

Every machine uses the same files: the `deploy/agent` folder.

## 1. Prepare the machine

- **Windows or macOS:** install [Docker Desktop](https://docs.docker.com/desktop/) and start it.
- **Linux or the Pi:** install Docker as in [deploy-pi.md step 1](deploy-pi.md#1-install-the-os-and-docker).

Then log in to the registry with a `read:packages` token ([how](deploy-pi.md#2-let-the-pi-download-the-images)):

```bash
docker login ghcr.io -u DaveTron4
```

## 2. Configure

Copy the `deploy/agent` folder from the repository to the machine (on the Pi you already have it in `~/craftctl/agent`). In that folder:

```bash
cp .env.example .env
```

Edit `.env`:

- `CONTROL_PLANE_URL`: `http://<the Pi's IP>:8080`. `/setup start` shows the exact value.
- `PAIR_CODE`: from `/setup start` in Discord (skip it if you moved your data from the laptop and copy the agent state below).
- `MC_PUBLIC_ADDRESS`: leave it empty for now. You fill it in after setting up playit.gg in step 4.

Check that the machine can reach the bot: opening `http://<the Pi's IP>:8080/health` in a browser should show `{"ok":true}`.

## 3. Start the agent

```bash
docker compose up -d
```

```bash
docker compose logs -f agent
```

You should see `Connected to the control plane`. In Discord, `/setup status` should show all ticks ✅. Add yourself to the whitelist with `/players whitelist add <name>` and try `/server start`.

## 4. Let friends join with playit.gg

[playit.gg](https://playit.gg) gives your server a public address and forwards players to it through an outgoing connection. You don't touch your router, and friends never see your home IP. The free plan is enough for a friend group.

1. Create a free account at playit.gg.
2. Run the playit agent on **the same machine as the Minecraft server**:
   - **Windows:** `winget install DevelopedMethods.playit` (or the installer from playit.gg/download). It runs as a background service and starts with Windows. Open it once and follow the link to claim it to your account.
   - **macOS:** install the `.pkg` from playit.gg/download, open it, and claim it.
   - **Linux or the Pi:** in the playit dashboard choose **Add agent → Docker** and copy the secret key. Put it in `.env` as `PLAYIT_SECRET=…`, then:

     ```bash
     docker compose --profile tunnel up -d
     ```

3. In the playit dashboard, **add a tunnel**: type **Minecraft Java**, local address **`127.0.0.1`**, local port **`25565`** (or your `MC_HOST_PORT`).
4. playit shows the tunnel's public address, something like `example.joinmc.link`. Put it in `.env`:

   ```
   MC_PUBLIC_ADDRESS=example.joinmc.link
   ```

   Include `:port` only if playit shows one. Then apply it:

   ```bash
   docker compose up -d
   ```

Now `/server start` and `/server status` show friends that address, and they add it in **Multiplayer → Add Server**. Players still need to be on the whitelist.

## Keep it up to date

New agent images are published on every merge to `main`. Update by hand:

```bash
docker compose pull
```

```bash
docker compose up -d
```

On Linux or the Pi you can schedule `deploy/update.sh` with cron like the bot ([how](deploy-pi.md#5-automatic-updates)); add `--profile tunnel` after the folder if you use the playit container. A running Minecraft server isn't interrupted by an agent update.

## Moving from the all-in-one laptop setup

If you followed [local-dev.md](local-dev.md), your world lives in the `craftctl_mc-data` volume. The `deploy/agent` setup uses its own volumes, so copy the world (and, if you moved the database to the Pi, the agent's pairing) across once.

1. Stop the Minecraft server (`/server stop`), then in the old `Bedrock-Control` folder stop everything and remove the old Minecraft container:

   ```powershell
   docker compose down
   ```

   ```powershell
   docker rm -f craftctl-mc
   ```

2. In the `deploy/agent` folder, create the new volumes without starting anything:

   ```powershell
   docker compose create
   ```

3. Copy the world:

   ```powershell
   docker run --rm -v craftctl_mc-data:/from -v craftctl-agent_mc-data:/to alpine cp -a /from/. /to/
   ```

4. Only if you moved the database to the Pi ([how](deploy-pi.md#move-your-laptops-data)), copy the pairing and backups too, and leave `PAIR_CODE` empty:

   ```powershell
   docker run --rm -v craftctl_agent-state:/from -v craftctl-agent_agent-state:/to alpine cp -a /from/. /to/
   ```

   Otherwise, run `/setup start` and put the new code in `PAIR_CODE`.

5. Start it:

   ```powershell
   docker compose up -d
   ```

The old volumes stay until you delete them, so you can go back if something goes wrong.

## Troubleshooting

| Symptom                                                 | Fix                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `The saved token was rejected`                          | The bot's database doesn't know this agent (for example a fresh Pi database). Run `/setup start`, set `PAIR_CODE`, and remove the agent's state: `docker compose down`, `docker volume rm craftctl-agent_agent-state`, `docker compose up -d`. This also deletes the agent's backups, so copy them first (`docker compose cp agent:/state/backups ./backups`). |
| `Disconnected (1006); reconnecting…` over and over      | The agent can't reach the Pi. Check `CONTROL_PLANE_URL` and the `/health` URL above.                                                                                                                                                                                                                                                                           |
| Friends get "Connection refused" through playit         | Is the server running (`/server status`)? Is the tunnel's local address `127.0.0.1` and the port your `MC_HOST_PORT`? Is the playit agent online in the dashboard?                                                                                                                                                                                             |
| Friends get "You are not whitelisted"                   | `/players whitelist add <their name>`.                                                                                                                                                                                                                                                                                                                         |
| Discord shows `localhost` instead of the playit address | Set `MC_PUBLIC_ADDRESS` and run `docker compose up -d` (not `restart`).                                                                                                                                                                                                                                                                                        |
| The server is slow or crashes on the Pi                 | Lower `/config memory`, use Paper (`/config loader paper`), keep the player count small, and use a USB SSD instead of the SD card.                                                                                                                                                                                                                             |
