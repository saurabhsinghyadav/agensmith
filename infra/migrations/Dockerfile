FROM node:24-bookworm-slim

# Prisma's native schema engine requires OpenSSL and the public root CA bundle.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /opt/agensmith

ARG PRISMA_VERSION
ARG DOTENV_VERSION

# Only migration dependencies are installed. Docker caches this layer between runs.
RUN npm install --no-save --package-lock=false "prisma@${PRISMA_VERSION}" "dotenv@${DOTENV_VERSION}" \
    && npm cache clean --force

ENV HOME=/tmp
ENV XDG_CACHE_HOME=/tmp/.cache

USER node
ENTRYPOINT ["node", "/opt/agensmith/node_modules/prisma/build/cli.js"]