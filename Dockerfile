# syntax=docker/dockerfile:1
# The Node release of .node-version, pinned by tag and SHA-256 digest
FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS builder
RUN npm install -g --ignore-scripts pnpm@12.29.0
WORKDIR /app

# Copy every workspace manifest that the context keeps, so the frozen install
# compares each one with the lockfile. tools/checks/check-versions.mjs holds the list.
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json .node-version .npmrc ./
COPY patches ./patches
COPY packages/api-client/package.json ./packages/api-client/
COPY packages/api-contract/package.json ./packages/api-contract/
COPY packages/core/package.json ./packages/core/
COPY packages/editor/package.json ./packages/editor/
COPY packages/logging/package.json ./packages/logging/
COPY packages/mail/package.json ./packages/mail/
COPY packages/markdown/package.json ./packages/markdown/
COPY packages/note-document/package.json ./packages/note-document/
COPY packages/storage-browser/package.json ./packages/storage-browser/
COPY packages/storage-server/package.json ./packages/storage-server/
COPY packages/sync/package.json ./packages/sync/
COPY packages/ui/package.json ./packages/ui/
COPY tools/sdk-codegen/package.json ./tools/sdk-codegen/
COPY apps/server/package.json ./apps/server/
COPY apps/web/package.json ./apps/web/

RUN pnpm install --frozen-lockfile --ignore-scripts

COPY LICENSE ./
COPY tsconfig.base.json tsconfig.json ./
COPY packages ./packages
COPY tools ./tools
COPY apps ./apps

# The web build writes the version into its page. It stops when the version and
# the commit do not agree. tools/release/app-version.mjs makes the version.
ARG SOURCE_COMMIT
ARG APP_VERSION
RUN --network=none \
    TIDYNOTEBOOK_BUILD_COMMIT="$SOURCE_COMMIT" \
    TIDYNOTEBOOK_BUILD_VERSION="$APP_VERSION" \
    pnpm build

# Make the files of the runner in one step, because a later step copies each
# file that it changes. /prod/packages holds the packages of other projects,
# /prod/application the server and its workspace packages, /prod/node the Node
# binary with its license.
#
# The install above applied the release age policy to the same versions, so the
# deploy needs no network for it.
#
# The image worker loads only the WebAssembly build of Sharp, so the native
# builds go.
#
# Node reads none of the deleted files. The source maps of the workspace
# packages stay, because a server error names the TypeScript line with them.
#
# Equal times give a layer the same digest in each release that keeps its files,
# so an upgrade does not download it again.
RUN --network=none set -e; \
    server=/prod/packages/app/server; \
    pnpm --filter @tidynotebook/server deploy --prod --offline --ignore-scripts --config.minimumReleaseAge=0 "$server"; \
    find "$server/node_modules" -regex '.*/@img[/+]sharp-\(linux\|libvips\)[^/]*' -prune -exec rm -r {} +; \
    node tools/release/runtime-dependencies.mjs "$server"; \
    node tools/release/distribution-notices.mjs "$server" /prod/licenses; \
    node tools/release/distribution-notices.mjs /usr/local/lib/node_modules/npm /prod/licenses/base-npm; \
    cd "$server"; \
    find . -type f \( -name '*.ts' -o -name '*.[cm]ts' -o -name '*.tsx' -o -name '*.d.ts.map' \) -delete; \
    find node_modules -type f \( -name '*.map' -o -iname '*.md' \) \
      ! -path '*/node_modules/@tidynotebook/*' ! -iname '*licen[cs]e*' ! -iname '*notice*' -delete; \
    rm node_modules/.modules.yaml node_modules/.pnpm-workspace-state-v1.json; \
    mkdir -p /prod/application/node_modules/.pnpm; \
    mv dist package.json pnpm-lock.yaml pnpm-workspace.yaml /prod/application/; \
    mv node_modules/.pnpm/@tidynotebook+* /prod/application/node_modules/.pnpm/; \
    install -D /usr/local/bin/node /prod/node/usr/local/bin/node; \
    install -D -m 644 /usr/local/LICENSE /prod/node/usr/local/LICENSE; \
    find /prod/packages /prod/node -exec touch --no-dereference --date=@0 {} +

FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS debian

FROM debian AS runner
# Node links libatomic1, which the Debian image does not hold. The entry point
# starts the server under tini.
RUN apt-get update && \
    apt-get install --no-install-recommends -y libatomic1 tini && \
    rm -rf /var/lib/apt/lists/* && \
    chmod ugo-s /usr/bin/mount /usr/bin/umount && \
    groupadd -g 10001 tidynotebook && \
    useradd -u 10001 -g tidynotebook -m -d /home/tidynotebook -s /bin/bash tidynotebook && \
    install -d -o tidynotebook -g tidynotebook /var/lib/notesapp

COPY --link --from=builder /prod/node /
COPY --link --from=builder /prod/packages /
WORKDIR /app
COPY --link --chown=10001:10001 --from=builder /prod/application /app/server
COPY --link --chown=10001:10001 --from=builder /app/apps/web/dist/web /app/web/dist/web
COPY --link --chown=10001:10001 --from=builder /app/apps/web/dist/debug-ids.json /app/web/dist/debug-ids.json
COPY --link --from=builder /prod/licenses /app/licenses
COPY --link tools/release/sharp-binaries.json /app/licenses/sharp-binaries.json
COPY --link --from=builder /app/LICENSE /app/LICENSE

# The entry point, its commands and the readiness health check.
COPY --link --chmod=755 docker/entrypoint.sh docker/init.sh docker/legacy-environment.sh docker/healthcheck.mjs /app/

ARG SOURCE_COMMIT
RUN --mount=type=bind,from=debian,source=/var/lib/dpkg,target=/tmp/base-dpkg \
    --mount=type=bind,source=tools,target=/tmp/tools \
    format='${binary:Package}\t${Version}\t${source:Package}\t${source:Version}\n' && \
    dpkg-query --admindir=/tmp/base-dpkg -W -f="$format" > /app/licenses/debian-base.tsv && \
    dpkg-query -W -f="$format" > /app/licenses/debian-runtime.tsv && \
    node /tmp/tools/release/image-sources.mjs /app/licenses "$SOURCE_COMMIT"

USER tidynotebook:tidynotebook

ENV NODE_ENV=production
ENV TIDYNOTEBOOK_BUILD_COMMIT=$SOURCE_COMMIT
ARG APP_VERSION
ENV TIDYNOTEBOOK_BUILD_VERSION=$APP_VERSION

EXPOSE 3000

CMD ["/app/entrypoint.sh"]
