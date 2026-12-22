# Builds the static site from the lab DB on a loop. Has read-only access to the DB; never serves traffic.
# Runs as APP_UID:APP_GID (set to the DB owner's uid/gid, e.g. `id adminbot`) so it can read the DB file.
FROM node:24-slim

ENV NODE_ENV=production \
    ASTRO_TELEMETRY_DISABLED=1 \
    NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund && npm cache clean --force

COPY astro.config.mjs tsconfig.json ./
COPY scripts ./scripts
COPY src ./src
COPY public ./public

# Code version is part of the rebuild fingerprint, so a new image always triggers a fresh build.
ARG BUILD_ID=unknown
ARG APP_UID=1000
ARG APP_GID=1000
ENV HOME=/app/.home
RUN echo "$BUILD_ID-$(date -u +%s)" > /app/.build-id \
 && mkdir -p /srv/site src/generated public/photos "$HOME" \
 && chown -R "$APP_UID:$APP_GID" /srv/site /app \
 && chmod +x scripts/build-loop.sh

USER ${APP_UID}:${APP_GID}
CMD ["sh", "scripts/build-loop.sh"]
