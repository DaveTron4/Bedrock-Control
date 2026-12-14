# syntax=docker/dockerfile:1
# One Dockerfile, two images: `--target agent` and `--target control-plane`.

# The build stages run on the build machine's own platform: their output is
# plain JavaScript with no native addons, and running Node under QEMU for
# arm64 crashes (illegal instruction). Only the final stages target arm64,
# and they just copy files.
FROM --platform=$BUILDPLATFORM node:22-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

FROM base AS build
# Fetch dependencies first so this layer is cached until the lockfile changes
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm fetch --frozen-lockfile
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --offline --frozen-lockfile
RUN pnpm --filter "@craftctl/agent..." --filter "@craftctl/control-plane..." run build
RUN pnpm --filter @craftctl/agent deploy --prod --legacy /out/agent \
 && pnpm --filter @craftctl/control-plane deploy --prod --legacy /out/control-plane

FROM node:22-alpine AS agent
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/agent .
# Runs as root: it needs the Docker socket, which is root-owned on Docker Desktop.
# Mount the socket only into this container.
CMD ["node", "dist/main.js"]

FROM node:22-alpine AS control-plane
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/control-plane .
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["node", "dist/main.js"]
