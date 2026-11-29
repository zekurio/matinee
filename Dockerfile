# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim AS build

ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    DO_NOT_TRACK=1

RUN corepack enable

WORKDIR /src

# Copy workspace manifests first so dependency installation caches cleanly
# when only application source files change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/client/package.json packages/client/package.json
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json

RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

COPY packages packages
COPY apps/server apps/server
COPY apps/web apps/web

RUN NODE_ENV=production pnpm --filter @matinee/server build \
    && NODE_ENV=production pnpm --filter @matinee/web build

FROM node:24-bookworm-slim AS runtime

ENV DEBIAN_FRONTEND=noninteractive

# Install jellyfin-ffmpeg from Jellyfin's official Debian repository and
# Mesa VA-API drivers for AMD/Intel GPUs.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
      ca-certificates \
      curl \
      gnupg \
    && install -d -m 0755 /etc/apt/keyrings \
    && curl -fsSL https://repo.jellyfin.org/jellyfin_team.gpg.key -o /tmp/jellyfin.asc \
    && gpg --dearmor -o /etc/apt/keyrings/jellyfin.gpg /tmp/jellyfin.asc \
    && rm -f /tmp/jellyfin.asc \
    && chmod 0644 /etc/apt/keyrings/jellyfin.gpg \
    && printf 'Types: deb\nURIs: https://repo.jellyfin.org/debian\nSuites: bookworm\nComponents: main\nArchitectures: %s\nSigned-By: /etc/apt/keyrings/jellyfin.gpg\n' \
      "$(dpkg --print-architecture)" \
      > /etc/apt/sources.list.d/jellyfin.sources \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
      jellyfin-ffmpeg7 \
      mesa-va-drivers \
    && apt-get purge -y --auto-remove gnupg curl \
    && rm -rf /var/lib/apt/lists/*

RUN groupadd --system matinee \
    && useradd --system --gid matinee --home-dir /data --no-create-home --shell /usr/sbin/nologin matinee \
    && mkdir -p /data /cache/transcodes \
    && chown -R matinee:matinee /data /cache/transcodes

WORKDIR /app

# esbuild bundles the server into /app/server and finds migrations at ../drizzle.
COPY --from=build /src/apps/server/dist/server /app/server
COPY --from=build /src/apps/server/dist/drizzle /app/drizzle
COPY --from=build /src/apps/web/dist /app/web

ENV NODE_ENV=production \
    HOST=:: \
    PORT=8420 \
    MATINEE_WEB_DIST=/app/web \
    MATINEE_DATA_DIR=/data \
    MATINEE_TRANSCODE_DIR=/cache/transcodes \
    MATINEE_FFMPEG_PATH=/usr/lib/jellyfin-ffmpeg/ffmpeg \
    MATINEE_FFPROBE_PATH=/usr/lib/jellyfin-ffmpeg/ffprobe

EXPOSE 8420/tcp 8421/udp

VOLUME ["/data", "/cache/transcodes"]

USER matinee

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || '8420') + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "/app/server/index.mjs"]
