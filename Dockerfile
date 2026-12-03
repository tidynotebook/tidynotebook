# syntax=docker/dockerfile:1
# The Node release of .node-version, pinned by tag and SHA-256 digest
FROM node:26.14.0-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c AS base

FROM base AS sources
WORKDIR /app
COPY tools/distribution-target.mjs tools/native-sources.mjs tools/workspace.mjs ./tools/
COPY tools/base-sources.json tools/native-source-cach[e]/base/ /source-inputs/base/
RUN node tools/native-sources.mjs /licenses/base-source /source-inputs/base /source-inputs/base/base-sources.json
COPY tools/runner-sources.json tools/native-source-cach[e]/runner/ /source-inputs/runner/
RUN node tools/native-sources.mjs /licenses/runner-source /source-inputs/runner /source-inputs/runner/runner-sources.json
COPY tools/base-packages.json ./tools/
RUN node tools/distribution-target.mjs tools/base-packages.json /licenses/base-source/original-binaries.json
COPY tools/sharp-sources.json ./tools/
RUN node tools/native-sources.mjs /licenses/sharp-source "" tools/sharp-sources.json

FROM base AS builder
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install -g --ignore-scripts pnpm@12.25.1
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml .npmrc .pnpmfile.cjs ./
COPY patches ./patches
# The install applies workspace patches to a new virtual store.
RUN pnpm fetch && rm -rf node_modules

# Copy every workspace manifest that the context keeps, so the frozen install
# compares each one with the lockfile. tools/check-versions.mjs holds the list.
COPY package.json .node-version ./
COPY packages/api-client/package.json ./packages/api-client/
COPY packages/api-contract/package.json ./packages/api-contract/
COPY packages/core/package.json ./packages/core/
COPY packages/editor/package.json ./packages/editor/
COPY packages/logging/package.json ./packages/logging/
COPY packages/markdown/package.json ./packages/markdown/
COPY packages/note-document/package.json ./packages/note-document/
COPY packages/storage-browser/package.json ./packages/storage-browser/
COPY packages/storage-server/package.json ./packages/storage-server/
COPY packages/sync/package.json ./packages/sync/
COPY packages/ui/package.json ./packages/ui/
COPY tools/sdk-codegen/package.json ./tools/sdk-codegen/
COPY apps/server/package.json ./apps/server/
COPY apps/web/package.json ./apps/web/

RUN --network=none pnpm install --offline --frozen-lockfile --ignore-scripts

COPY LICENSE README.md Dockerfile ./
COPY docker/entrypoint.sh docker/healthcheck.mjs ./docker/
COPY tsconfig.base.json tsconfig.json ./
COPY packages ./packages
COPY tools ./tools
COPY apps ./apps

RUN --network=none pnpm build
RUN --mount=type=cache,target=/root/.cache/pnpm,sharing=locked \
    pnpm --filter @notesapp/server deploy --prod --prefer-offline --ignore-scripts /prod/server
RUN node tools/runtime-dependencies.mjs /prod/server && \
    node tools/distribution-notices.mjs /prod/server /prod/licenses && \
    node tools/distribution-notices.mjs /usr/local/lib/node_modules/npm /prod/licenses/base-npm
# The archive holds the preferred first-party source and the exact build inputs.
RUN tar --exclude='node_modules' --exclude='dist' --exclude='*.tsbuildinfo' \
    --exclude='tools/native-source-cache' \
    -czf /prod/licenses/core-source.tar.gz LICENSE README.md Dockerfile docker \
    package.json pnpm-lock.yaml pnpm-workspace.yaml .node-version .npmrc .pnpmfile.cjs \
    tsconfig.json tsconfig.base.json patches packages apps/server apps/web tools

FROM base AS runner
RUN apt-get update && apt-get install --no-install-recommends -y \
    libpcre2-8-0=10.42-1+deb12u2 perl-base=5.36.0-7+deb12u4 && \
    rm -rf /var/lib/apt/lists/*
RUN chmod ugo-s /usr/bin/mount /usr/bin/umount

# Build tools are unused in the runner. Original layer terms stay bundled.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# Create non-root system group and user
RUN groupadd -g 10001 notesapp && \
    useradd -u 10001 -g notesapp -m -d /home/notesapp -s /bin/bash notesapp

# Create attachment storage directory
RUN mkdir -p /var/lib/notesapp && chown -R notesapp:notesapp /var/lib/notesapp

WORKDIR /app

# Copy production server dependencies and built web assets only.
COPY --link --chown=10001:10001 --from=builder /prod/server /app/server
COPY --link --chown=10001:10001 --from=builder /app/apps/web/dist /app/web/dist
COPY --link --from=sources /licenses/base-source /app/licenses/base-source
COPY --link --from=sources /licenses/runner-source /app/licenses/runner-source
COPY --link --from=sources /licenses/sharp-source /app/licenses/sharp-source
COPY --link --from=builder /prod/licenses /app/licenses
COPY --link --from=builder /app/LICENSE /app/LICENSE
COPY --chown=notesapp:notesapp tools/runtime-dependencies.mjs /app/runtime-dependencies.mjs

# Migrate-then-serve entry point and the readiness health check.
COPY --chown=notesapp:notesapp --chmod=755 docker/entrypoint.sh /app/entrypoint.sh
COPY --chown=notesapp:notesapp docker/healthcheck.mjs /app/healthcheck.mjs

USER notesapp:notesapp

ENV NODE_ENV=production
ENV NOTESAPP_HOST=0.0.0.0
ENV NOTESAPP_PORT=3000
ENV NOTESAPP_STORAGE_ROOT=/var/lib/notesapp

EXPOSE 3000

CMD ["/app/entrypoint.sh"]
