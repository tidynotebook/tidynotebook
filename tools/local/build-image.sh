#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
builder=tidynotebook-local-v0351
buildkit=moby/buildkit:v0.35.1@sha256:baf6138eb8c37644800c7c913fba051e840ebb9ba13eaf92d92ef9a1712d0b4c
cache="${XDG_CACHE_HOME:-$HOME/.cache}/tidynotebook/docker"
mkdir -p "$cache"
if command -v flock >/dev/null; then
  exec 9>"$cache/build.lock"
  flock 9
fi

if ! docker buildx inspect "$builder" >/dev/null 2>&1; then
  docker buildx create --name "$builder" --driver docker-container \
    --driver-opt "image=$buildkit" --buildkitd-config tools/local/buildkitd.toml
fi
if ! docker buildx inspect "$builder" | grep -E '^Driver:[[:space:]]+docker-container$' >/dev/null; then
  echo "The $builder builder requires the docker-container driver." >&2
  exit 1
fi

docker buildx build --builder "$builder" --provenance=false --sbom=false \
  --load --tag "${1:-tidynotebook-local:latest}" .
