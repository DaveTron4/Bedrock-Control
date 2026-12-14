# Getting started: your own Minecraft server, controlled from Discord

craftctl lets your Discord server start, stop and manage a Minecraft Java server. The Minecraft server runs on **a computer you own** (a gaming PC, laptop or home server) or a cloud server you rent. It shuts itself down when nobody is playing, and friends control it with slash commands like `/server start`.

It takes about 15 minutes:

1. Add the bot to your Discord server.
2. Install Docker on the computer that will run Minecraft.
3. Run `/setup start`, save the file it gives you, and start it.
4. Give friends a public address with playit.gg.

## 1. Add the bot

Open the invite link and choose your Discord server. You need the **Manage Server** permission there.

> **Invite link:** `https://discord.com/oauth2/authorize?client_id=<APPLICATION_ID>&scope=bot+applications.commands&permissions=51200`
>
> (Bot operators: put your app's Application ID in place of `<APPLICATION_ID>` before sharing. 51200 = View Channels, Send Messages, Embed Links, Attach Files.)

## 2. Install Docker on the Minecraft computer

- **Windows or macOS:** install [Docker Desktop](https://docs.docker.com/get-started/get-docker/), open it, and wait until it says the engine is running.
- **Linux:** `curl -fsSL https://get.docker.com | sh`

The computer has to be on while people play. Plan on at least 4 GB of free memory for a few players.

## 3. Pair the computer with your Discord server

1. In Discord, in the channel where the bot should post updates, run **`/setup start`** and accept the Minecraft EULA.
2. The bot replies (only you can see it) with a pairing code and a file named **`compose.yaml`**. Download it.
3. On the Minecraft computer, make a new folder, for example `Documents\craftctl`, and put `compose.yaml` in it.
4. Open a terminal in that folder. On Windows, right-click inside the folder and choose **Open in Terminal**. Then run:

   ```bash
   docker compose up -d
   ```

5. In Discord, run **`/setup status`**. **Agent online** should be ✅.

The code works once and expires after 15 minutes. If it expires, run `/setup start` again and use the new file.

## 4. Let friends join from anywhere

Your server needs an address that works outside your home. [playit.gg](https://playit.gg) gives you one for free, without touching your router:

1. On the **Minecraft computer**, install playit. On Windows: `winget install DevelopedMethods.playit`. For other systems, see playit.gg/download. Open it and follow the link to create an account and claim it.
2. In the playit dashboard, **add a tunnel**: type **Minecraft Java**, local address `127.0.0.1`, local port `25565`.
3. Copy the address playit shows (like `something.joinmc.link`).
4. Open `compose.yaml` in a text editor and put it on the `MC_PUBLIC_ADDRESS` line:

   ```yaml
   MC_PUBLIC_ADDRESS: 'something.joinmc.link'
   ```

5. Save, and in the same folder run `docker compose up -d` again.

## 5. Play

- Add players: `/players whitelist add <Minecraft name>`
- Start: `/server start`. The first start downloads Minecraft and takes a few minutes. The bot posts the address when it's ready.
- Friends join in **Minecraft Java → Multiplayer → Add Server** with that address.
- When everyone leaves, the server saves, backs up and stops by itself. Change the delay with `/settings idle-timeout`.

See `/help` for everything else, such as the version, server type, memory and who may start or stop the server (`/permissions`).

## Day to day

| Task                           | What to do                                                                                           |
| ------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Update the agent               | In the folder: `docker compose pull`, then `docker compose up -d`                                    |
| Move to another computer       | `/setup reset`, then follow step 3 on the new computer (copy the world first if you want to keep it) |
| See what the agent is doing    | In the folder: `docker compose logs -f agent`                                                        |
| Stop craftctl on this computer | `/server stop`, then in the folder: `docker compose down`                                            |

## Troubleshooting

| Problem                                  | Fix                                                                                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker` isn't recognised                | Docker Desktop isn't installed or isn't running. Start it and open a new terminal.                                                           |
| `/setup status` says Agent online ❌     | Run `docker compose logs agent` in the folder. "not paired yet" or "token was rejected" means run `/setup start` again and use the new file. |
| "The host is offline" in Discord         | The computer is off, asleep, or Docker isn't running. Start Docker, then `docker compose up -d` in the folder.                               |
| Discord shows `localhost` as the address | Fill in `MC_PUBLIC_ADDRESS` in `compose.yaml` and run `docker compose up -d` again.                                                          |
| Friends get "Connection refused"         | Is the server running (`/server status`)? Is playit online, with the tunnel pointing at `127.0.0.1:25565`?                                   |
| Friends get "You are not whitelisted"    | `/players whitelist add <name>`                                                                                                              |
