#!/bin/sh
# Pull newer craftctl images and recreate only the containers that changed.
# Usage: deploy/update.sh <folder with compose.yaml and .env> [compose args]
# Schedule it on the Pi with cron (see docs/deploy-pi.md), e.g.
#   */15 * * * * /home/pi/craftctl/deploy/update.sh /home/pi/craftctl/deploy/control-plane >> /home/pi/craftctl-update.log 2>&1
set -eu
cd "${1:?usage: update.sh <deploy folder> [compose args]}"
shift
echo "$(date -Iseconds) checking for updates in $(pwd)"
docker compose "$@" pull --quiet
docker compose "$@" up -d --remove-orphans
docker image prune -f > /dev/null
