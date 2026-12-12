# Runbook: move the legacy EC2 server onto the `legacy/` layout

Run this once after the M0 merge, which moved `bot/`, `lambda/` and `infra/` into `legacy/`. Until you do:

- the backup script links on the instance point at paths that no longer exist, so **the backup on shutdown fails**;
- whitelist, ops and bans still live inside the container.

**Do this before you make the repo private**, or set up a deploy key first (see the end of this page). Otherwise `git pull` on the instance fails.

Do it when nobody is playing. Replace `<ELASTIC-IP>` with your own address.

## 1. Start and connect

Start the server with `/start` in Discord, then connect:

```bash
ssh -i bedrock_control.pem ubuntu@<ELASTIC-IP>
```

## 2. Make a local safety copy (your undo button)

```bash
sudo tar czf ~/world-pre-migration.tar.gz -C /opt/minecraft world server.properties whitelist.json ops.json banned-players.json banned-ips.json
```

## 3. Check that the instance can write to S3

```bash
aws s3 ls s3://bedrock-control-s3-bucket/
```

If you get **AccessDenied**:

1. In the AWS console, open EC2 → your instance → Security → IAM role.
2. Edit the role's S3 policy so it names `bedrock-control-s3-bucket`. `legacy/infra/iam-policy.json` has the correct policy.

## 4. Pull the new code and relink the scripts

```bash
cd ~/Bedrock-Control && git pull origin main
```

```bash
bash legacy/infra/deploy.sh
```

`deploy.sh` asks two questions. Answer **n** to "Rebuild Docker image?" and **n** to "Restart Minecraft server?"; the next step handles both.

## 5. Recreate the container with the new data mount

This copies whitelist, ops and bans out of the old container, rebuilds the image, and starts a container that keeps everything on the host disk. It never overwrites an existing world with the S3 copy.

```bash
sudo bash legacy/infra/scripts/bootstrap-docker.sh
```

## 6. Set a strong RCON password

```bash
openssl rand -hex 32
```

Edit `/opt/minecraft/server.properties`:

- set `rcon.password=` to the value you just generated
- make sure `enable-rcon=true`

Then restart:

```bash
sudo systemctl restart minecraft-docker
```

## 7. Check it worked

```bash
readlink /opt/minecraft/backup_and_upload.sh
```

```bash
docker ps
```

- The first command should print a path containing `/legacy/infra/scripts/`.
- `docker ps` should show `mc-server` running.
- Join the game and check that the whitelist still works.

## 8. Update the bot and the Lambda

Generate a second secret, for `BOT_NOTIFY_SECRET`:

```bash
openssl rand -hex 32
```

In the bot's `.env` (run the bot from `legacy/bot`), set:

- `RCON_PASSWORD`: the value from step 6
- `BOT_NOTIFY_SECRET`: the value you just generated

Rebuild the Lambda on your own computer:

```bash
cd legacy/lambda/janitor && npm ci && npm run package
```

In the Lambda console:

1. Go to **Code → Upload from → .zip file** and choose `janitor.zip`.
2. Under **Configuration → Environment variables**, set `RCON_PASSWORD`, `BOT_NOTIFY_SECRET` (the same values as the bot) and `BOT_NOTIFY_URL`.

## 9. Final test

1. Run `/stop` in Discord.
2. Check that a new backup appeared (look for a fresh timestamp):
   ```bash
   aws s3 ls s3://bedrock-control-s3-bucket/backups/
   ```
3. Run `/start` and check that the world is intact.

## Rollback

```bash
sudo systemctl stop minecraft-docker
```

```bash
sudo tar xzf ~/world-pre-migration.tar.gz -C /opt/minecraft
```

```bash
sudo systemctl start minecraft-docker
```

## After the repo goes private: deploy key

Once the repo is private, `git pull` on the instance (and on the Pi) needs credentials. Use a read-only deploy key.

1. On the instance:
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/bedrock_deploy -N ""
   ```
   ```bash
   cat ~/.ssh/bedrock_deploy.pub
   ```
2. In GitHub, go to the repo's **Settings → Deploy keys → Add deploy key**. Paste the public key and leave "Allow write access" **unchecked**.
3. Back on the instance:
   ```bash
   cd ~/Bedrock-Control && git remote set-url origin git@github.com:DaveTron4/Bedrock-Control.git
   ```
   ```bash
   git config core.sshCommand "ssh -i ~/.ssh/bedrock_deploy -o IdentitiesOnly=yes"
   ```
   ```bash
   git pull origin main
   ```

Repeat on the Pi with its own key. GitHub only allows a deploy key to be used on one repo, and one key per machine is safer anyway.
