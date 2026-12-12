# Run craftctl on your own computer (Windows)

This guide runs the whole platform on one Windows laptop: the Discord bot, its database, the agent and the Minecraft server. It's for testing. Your laptop plays the role of the "customer's machine", and you don't need AWS or a Raspberry Pi.

Everything runs in Docker, so you don't install Node or Java.

```
Docker Desktop
├─ postgres        the bot's database
├─ control-plane   the Discord bot (+ the endpoint agents connect to)
├─ agent           controls Minecraft on this machine
└─ craftctl-mc     the Minecraft server (the agent creates it on /server start)
```

## 1. Install

1. **Docker Desktop** for Windows: <https://docs.docker.com/desktop/setup/install/windows-install/>. Keep the default **WSL 2** backend. Restart when asked, open Docker Desktop once, and wait until it says **Engine running**.
2. **Git for Windows**: <https://git-scm.com/download/win>.

## 2. Set up the Discord bot

Use your existing application in the [Discord Developer Portal](https://discord.com/developers/applications).

1. **Bot → Reset Token**, then copy the token. Treat any old token as leaked (it lived on the Pi) and never share the new one.
2. **General Information**: copy the **Application ID**.
3. **OAuth2 → URL Generator**:
   - Scopes: `bot` and `applications.commands`.
   - Bot permissions: **View Channels**, **Send Messages**, **Embed Links** and **Attach Files**.
   - Open the generated URL and add the bot to your test server.
4. In Discord, turn on **Settings → Advanced → Developer Mode**. Then right-click your server's icon and choose **Copy Server ID**.

The bot needs no privileged intents.

## 3. Start the bot

Open **PowerShell**:

```powershell
git clone https://github.com/DaveTron4/Bedrock-Control.git
cd Bedrock-Control
copy .env.example .env
notepad .env
```

In `.env`, fill in `DISCORD_TOKEN`, `DISCORD_CLIENT_ID` and `DISCORD_DEV_GUILD_ID` (your server ID). Save the file. Then start everything except the agent:

```powershell
docker compose up -d --build postgres control-plane
```

The first build takes a few minutes. Check that the bot logged in:

```powershell
docker compose logs control-plane
```

You should see `Discord bot logged in as …` and `Registered commands in guild …`. Your commands now show up in Discord when you type `/`.

## 4. Pair the agent

1. In Discord, run **`/setup start`** in the channel where you want notifications, then click **I accept the Minecraft EULA**.
2. Copy the pairing code (it looks like `ABCD-EFGH`) into `.env` as `PAIR_CODE=ABCD-EFGH`.
3. Start the agent:

   ```powershell
   docker compose up -d --build agent
   ```

4. Run **`/setup status`** in Discord. All three ticks should be ✅.

The code works once and expires after 15 minutes. If it expires, run `/setup start` again. After pairing, the agent keeps its token, so you can delete `PAIR_CODE` from `.env`.

## 5. Play

1. Add yourself to the whitelist: **`/players whitelist add <your Minecraft name>`**.
2. Run **`/server start`**. The first start downloads Minecraft and takes 2–5 minutes; the message updates when the server is ready.
3. In Minecraft Java Edition, choose **Multiplayer → Add Server** and use the address **`localhost`**.

If Windows Firewall asks about Docker, allow it on private networks.

Friends on the same Wi-Fi can join with your laptop's local IP address (`ipconfig` shows it as **IPv4 Address**). For friends elsewhere, set up a playit.gg tunnel as in [agent-host.md](agent-host.md#4-let-friends-join-with-playitgg) and put its address in `.env` as `MC_PUBLIC_ADDRESS`.

## 6. Things to try

| Try                                                  | What should happen                                                                                                   |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `/server status`, `/players list`                    | Shows the state, version and who's online                                                                            |
| `/config motd Hello friends`, then `/server restart` | The new message shows in the Minecraft server list                                                                   |
| `/players whitelist add <friend>` while running      | Works right away, no restart needed                                                                                  |
| `/settings idle-timeout 5`, then leave the game      | After about 3 minutes you get a warning, and after about 5 the server saves, backs up and stops. The channel is told |
| `/server stop`                                       | 30-second warning in game, then save, backup, stop                                                                   |
| `/permissions set @Friends operator`                 | Members of that role can stop the server and edit the whitelist                                                      |
| `/server logs`                                       | Admins get the server log as a file                                                                                  |

## 7. Day to day

After editing `.env`, run `docker compose up -d` (not `restart`). Only `up` recreates the containers with the new values.

See what's happening:

```powershell
docker compose logs -f control-plane agent
```

Stop the Minecraft server with `/server stop` first, then stop everything:

```powershell
docker compose down
```

Start again later (no new pairing needed):

```powershell
docker compose up -d
```

Your world, backups and the bot's database live in Docker volumes and survive `down`. Copy the backups to your laptop:

```powershell
docker compose cp agent:/state/backups ./backups
```

**Start over completely** (this deletes the world, the backups and the pairing):

```powershell
docker rm -f craftctl-mc
docker compose down -v
```

## Next: move the bot to a Raspberry Pi

When you want the bot online while your laptop is off, follow [deploy-pi.md](deploy-pi.md). Minecraft can stay on this laptop: [agent-host.md](agent-host.md) explains how to point the agent at the Pi and keep your world.

## Troubleshooting

| Problem                                                                    | Fix                                                                                                                                                              |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker compose` says `Set DISCORD_TOKEN in .env`                          | `.env` is missing or not saved next to `compose.yaml`                                                                                                            |
| control-plane logs `Discord rejected DISCORD_TOKEN` or `401: Unauthorized` | The token is wrong or was reset. Copy a fresh one from **Bot → Reset Token** (not OAuth2 → Client Secret) into `.env`, then `docker compose up -d control-plane` |
| Slash commands don't appear                                                | Check `DISCORD_DEV_GUILD_ID`, and that the invite URL included `applications.commands`. Restart Discord                                                          |
| `/setup status` says the agent is offline                                  | `docker compose logs agent`. "Not paired yet" means `PAIR_CODE` is empty; "invalid, expired or already used" means run `/setup start` again                      |
| `/server start` says the server stopped while starting                     | Run `/server logs`. Out of memory is common: lower it with `/config memory 2`, or give Docker Desktop more memory                                                |
| `docker compose down` fails with "network … has active endpoints"          | The Minecraft server is still running: `docker rm -f craftctl-mc`, then try again                                                                                |
| Port 25565 is already in use                                               | Set `MC_HOST_PORT=25566` in `.env`, run `docker compose up -d agent`, and join `localhost:25566`                                                                 |
