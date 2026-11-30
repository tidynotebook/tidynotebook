#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."
builder=notesapp-local-v0351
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
if ! docker buildx inspect "$builder" | grep -Eq '^Driver:[[:space:]]+docker-container$'; then
  echo "The $builder builder requires the docker-container driver." >&2
  exit 1
fi

build=(docker buildx build --builder "$builder" --provenance=false --sbom=false)
native_build=("${build[@]}" --target native-libraries)
if [[ -f "$cache/native/index.json" ]]; then
  native_build+=(--cache-from "type=local,src=$cache/native")
fi
"${native_build[@]}" \
  --cache-to "type=local,dest=$cache/native,mode=max" --output type=cacheonly .
"${build[@]}" --cache-from "type=local,src=$cache/native" \
  --load --tag "${1:-notesapp-local:latest}" .
