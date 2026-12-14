# Run the bot on a Raspberry Pi

This guide moves the Discord bot (the control plane) and its database from your laptop to a Raspberry Pi. The Pi is on all the time, so friends can use `/server start` whenever they like, and it picks up new versions by itself.

The Minecraft server does **not** have to run on the Pi. It runs wherever the agent runs: your laptop, a gaming PC or the Pi itself. See [agent-host.md](agent-host.md).

```
Raspberry Pi (always on)                 Minecraft host (laptop, PC or the Pi)
├─ postgres        database              ├─ agent        connects out to the Pi
├─ control-plane   Discord bot  ◄──────── ws ──┘ │
└─ db-backup       nightly dump          └─ craftctl-mc  started on /server start
                                                    ▲
                                  friends ── playit.gg tunnel
```

**You need:** a Raspberry Pi 4 or 5 (2 GB is plenty for the bot alone; 8 GB if Minecraft will run on it too), a 16 GB+ microSD card or USB SSD, and a network cable or Wi-Fi.

## 1. Install the OS and Docker

1. On your laptop, open **Raspberry Pi Imager** and choose **Raspberry Pi OS Lite (64-bit)**. The images are built for 64-bit ARM only.
2. In the Imager's settings, set a hostname (for example `craftctl-pi`), a username and password, your Wi-Fi if needed, and **enable SSH**. Write the card and boot the Pi.
3. Give the Pi a **fixed IP address**: in your router's admin page, add a DHCP reservation for it (often under "LAN", "DHCP" or "Address reservation"). The examples below use `192.168.1.50`.
4. From your laptop, connect and install Docker:

   ```bash
   ssh <your-user>@craftctl-pi.local
   ```

   ```bash
   curl -fsSL https://get.docker.com | sh
   ```

   ```bash
   sudo usermod -aG docker $USER
   ```

   Log out and back in (`exit`, then `ssh` again) so the group change applies. `docker run --rm hello-world` should now work.

## 2. Let the Pi download the images

The images live in GitHub's container registry next to the repository. While the repository is private, so are they, and the Pi needs a token to pull them.

1. On GitHub: **Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token**. Select only **`read:packages`**. (Fine-grained tokens don't work with the container registry yet.)
2. On the Pi:

   ```bash
   docker login ghcr.io -u DaveTron4
   ```

   Paste the token as the password. Docker stores it in `~/.docker/config.json`.

## 3. Copy the deploy files

In the `Bedrock-Control` folder on your laptop, first get the latest version so you have the `deploy` folder:

```powershell
git checkout main
```

```powershell
git pull
```

Then copy it to the Pi (PowerShell has `scp` built in). If `<pi-name>.local` doesn't resolve, use the Pi's IP address instead (`hostname -I` on the Pi shows it):

```bash
scp -r deploy <your-user>@craftctl-pi.local:~/craftctl
```

On the Pi you now have `~/craftctl/control-plane`, `~/craftctl/agent` and `~/craftctl/update.sh`.

## 4. Configure and start

```bash
cd ~/craftctl/control-plane
```

```bash
cp .env.example .env
```

```bash
nano .env
```

- `DISCORD_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_DEV_GUILD_ID`: the same values as in your laptop's `.env`.
- `POSTGRES_PASSWORD`: any long random string (`openssl rand -hex 24` makes one).
- `AGENT_CONTROL_PLANE_URL`: `http://<the Pi's fixed IP>:8080`. `/setup start` shows this to whoever sets up an agent.

**Stop the bot on your laptop first.** Two copies of the bot with the same token fight over every command. In the laptop's `Bedrock-Control` folder:

```powershell
docker compose stop control-plane postgres
```

(Optional: to keep your current Discord setup, config and pairing, move the laptop's database first. See [Move your laptop's data](#move-your-laptops-data) below.)

Then on the Pi:

```bash
docker compose up -d
```

```bash
docker compose logs -f control-plane
```

Wait for `Discord bot logged in as …`, then press Ctrl+C. The bot now answers from the Pi. Turn your laptop off and try `/help` to check.

Port 8080 is open to your home network so agents can reach the Pi. **Never forward it on your router.** The agent endpoint is token-protected, but it isn't built to face the internet yet.

## 5. Automatic updates

Every merge to `main` publishes new `:edge` images. Let the Pi check for them every 15 minutes:

```bash
crontab -e
```

Add this line (replace `<your-user>`):

```
*/15 * * * * /home/<your-user>/craftctl/update.sh /home/<your-user>/craftctl/control-plane >> /home/<your-user>/craftctl/update.log 2>&1
```

`update.sh` runs `docker compose pull` and `up -d`, which recreates only the containers whose image changed. To update right away, run the same command by hand. To follow releases only instead of every merge, set `CRAFTCTL_TAG=stable` in `.env`.

## 6. Pair an agent

In Discord, run `/setup start` (or `/setup status` if you moved your data and the agent is already paired). Then follow [agent-host.md](agent-host.md) on the machine that will run Minecraft.

## Move your laptop's data

Without this step, the Pi starts with an empty database: run `/setup start` again and re-pair the agent. To keep everything (EULA, channel, `/config` settings, role levels and the agent's pairing), copy the database over before the first `docker compose up -d` on the Pi.

On the laptop, in `Bedrock-Control` (the bot must be stopped, `postgres` running):

```powershell
docker compose up -d postgres
```

```powershell
docker compose exec postgres pg_dump -U craftctl --clean --if-exists -f /tmp/craftctl.sql craftctl
```

```powershell
docker compose cp postgres:/tmp/craftctl.sql craftctl.sql
```

```powershell
scp craftctl.sql <your-user>@craftctl-pi.local:~/craftctl/control-plane/
```

```powershell
docker compose stop postgres
```

On the Pi, in `~/craftctl/control-plane`:

```bash
docker compose up -d postgres
```

```bash
docker compose cp craftctl.sql postgres:/tmp/craftctl.sql
```

```bash
docker compose exec postgres psql -U craftctl -d craftctl -f /tmp/craftctl.sql
```

```bash
docker compose up -d
```

The agent's existing token is now valid against the Pi, so the agent only needs its `CONTROL_PLANE_URL` changed (see [agent-host.md](agent-host.md)).

## Day to day

| Task                  | Command (in `~/craftctl/control-plane`)                   |
| --------------------- | --------------------------------------------------------- |
| See the logs          | `docker compose logs -f control-plane`                    |
| Restart the bot       | `docker compose restart control-plane`                    |
| Apply `.env` changes  | `docker compose up -d` (a restart doesn't re-read `.env`) |
| List database backups | `docker compose exec db-backup ls -lh /backups`           |
| What's running        | `docker compose ps`                                       |

### Restore the database from a nightly backup

```bash
docker compose stop control-plane
```

```bash
docker compose exec db-backup sh -c 'gunzip -c /backups/<file>.sql.gz | psql'
```

```bash
docker compose start control-plane
```

The backups live in a Docker volume on the Pi's SD card. Copy one off the Pi now and then (`docker compose cp db-backup:/backups/<file>.sql.gz .`, then `scp` it to your laptop) in case the card dies.

## Agents outside your home network

The agent connects to `http://<Pi IP>:8080`, which only works on your home network. To run the agent somewhere else, such as a friend's PC, put both machines on [Tailscale](https://tailscale.com/) (free for personal use):

1. Install Tailscale on the Pi (`curl -fsSL https://tailscale.com/install.sh | sh`, then `sudo tailscale up`) and on the other machine, signed in to the same account.
2. In the Tailscale admin page, note the Pi's `100.x.y.z` address.
3. On the other machine, set `CONTROL_PLANE_URL=http://100.x.y.z:8080` in the agent's `.env`.

Tailscale encrypts the traffic, and nothing is exposed to the internet. Set `AGENT_CONTROL_PLANE_URL` on the Pi to the Tailscale address too if that's what new agents should use.

## Go public with Cloudflare Tunnel

Until now the bot only accepts agents from your home network or Tailscale. To let anyone pair a machine (friends in other houses, beta testers), give the bot a public HTTPS address with a [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/). The Pi makes an outgoing connection to Cloudflare, so nothing is opened on your router and your home IP stays hidden.

**You need:** a free Cloudflare account and a domain whose DNS is on Cloudflare. You can buy one there (about $10/year) or move an existing one.

### 1. Create the tunnel (in your browser)

1. In the Cloudflare dashboard, open **Zero Trust → Networks → Tunnels** and choose **Create a tunnel → Cloudflared**. Name it `craftctl`.
2. For the environment, choose **Docker**. Cloudflare shows a command with `--token eyJ…`. Copy only the long token after `--token`. It's a secret: don't share it.
3. Add a **public hostname** (Cloudflare may call it a _published application route_):
   - Subdomain `craftctl`, your domain.
   - Service type **HTTP**, URL **`control-plane:8080`**.
4. Save.

### 2. Turn it on (on the PI)

In `~/craftctl/control-plane`:

```bash
nano .env
```

Set or add these lines (use your domain and token):

```
CLOUDFLARE_TUNNEL_TOKEN=eyJ...
AGENT_CONTROL_PLANE_URL=https://craftctl.your-domain.com
TRUST_PROXY=cloudflare
BIND_ADDRESS=127.0.0.1
```

`BIND_ADDRESS=127.0.0.1` closes port 8080 to your network, so the tunnel is the only way in. That's what makes `TRUST_PROXY=cloudflare` safe: the bot then trusts Cloudflare's header for each visitor's real IP when it rate-limits pairing.

Start everything with the tunnel:

```bash
docker compose --profile tunnel up -d
```

Check it from any computer, including your phone on mobile data:

```bash
curl https://craftctl.your-domain.com/health
```

You should see `{"ok":true}`. Add `--profile tunnel` to your cron line too, after the folder:

```
*/15 * * * * /home/<your-user>/craftctl/update.sh /home/<your-user>/craftctl/control-plane --profile tunnel >> /home/<your-user>/craftctl/update.log 2>&1
```

### 3. Move your own agent to the public address (on the LAPTOP)

In `deploy\agent`, run `notepad .env`, set `CONTROL_PLANE_URL=https://craftctl.your-domain.com`, then run `docker compose up -d`. Its pairing stays valid, and you no longer need Tailscale for it.

### 4. Let other Discord servers add the bot

1. In the [Discord Developer Portal](https://discord.com/developers/applications), open your app → **Bot**, and turn on **Public Bot**.
2. Make the commands global. **On the PI**, in `.env`, empty `DISCORD_DEV_GUILD_ID=` and set `DISCORD_CLEAR_GUILD_COMMANDS=<your test server ID>`, which removes the old test-server copies so commands don't show twice. Then run `docker compose --profile tunnel up -d`. Global commands can take up to an hour to appear. After one successful start, empty `DISCORD_CLEAR_GUILD_COMMANDS=` again.
3. Share the invite link and the customer guide, [getting-started.md](getting-started.md).

### 5. Make the agent image public (on GitHub)

Other people's machines must download the agent without your token. On GitHub, open your profile → **Packages → craftctl-agent → Package settings → Change visibility → Public**. The bot image and the repository stay private.

The file `/setup start` hands out uses `craftctl-agent:stable`, which exists once a release has been published (merge release-please's `chore(main): release …` PR). To hand out `:edge` instead, set `AGENT_IMAGE=ghcr.io/davetron4/craftctl-agent:edge` in `.env`.

## Troubleshooting

| Symptom                                                   | Fix                                                                                                                                                                       |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pull access denied` / `unauthorized` for `ghcr.io/...`   | Run `docker login ghcr.io` again with a token that has `read:packages`. For cron, log in as the same user that owns the crontab.                                          |
| `no matching manifest for linux/arm/v7`                   | The OS is 32-bit. Reinstall with **Raspberry Pi OS Lite (64-bit)**.                                                                                                       |
| Commands answer twice, or fail with "Unknown interaction" | The laptop's bot is still running. `docker compose stop control-plane` on the laptop.                                                                                     |
| The agent logs `ECONNREFUSED` or times out                | Check the Pi's IP and that `curl http://<Pi IP>:8080/health` works from the agent's machine. Some routers isolate Wi-Fi clients ("AP isolation").                         |
| `https://craftctl.…/health` shows a Cloudflare error 502  | The tunnel works but can't reach the bot: the public hostname's service must be `http://control-plane:8080`, and `docker compose ps` should show `control-plane` running. |
| `Database ready` never appears                            | `docker compose logs postgres`. If you changed `POSTGRES_PASSWORD` after the first start, the old one is still in the volume.                                             |
