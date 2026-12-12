#!/usr/bin/env bash
# Print the fixed image of one official Tidy Notebook release.
#
# Run it from a checkout of that release. It downloads the release manifest
# over HTTPS without a login, checks that the manifest belongs to this repository,
# this tag and this checkout, and prints one TIDYNOTEBOOK_IMAGE line with the
# image digest. The digest names one image for good, so a later pull cannot
# get a different image.
set -euo pipefail

REPOSITORY='tidynotebook/tidynotebook'
IMAGE='ghcr.io/tidynotebook/tidynotebook'
LEGACY_IMAGE='ghcr.io/tidynotebook/core'

fail() {
  printf 'Tidy Notebook image: %s\n' "$1" >&2
  exit 1
}

if [[ "${1:-}" == --help ]]; then
  printf '%s\n' 'Usage: tools/ops/select-image.sh TAG' \
    '  Prints the TIDYNOTEBOOK_IMAGE line of one release, for example v1.2.3.'
  exit 0
fi
[[ $# -eq 1 ]] || fail 'name one release tag, for example v1.2.3.'
TAG="$1"
[[ "$TAG" =~ ^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || \
  fail "$TAG is not a release tag. A release tag looks like v1.2.3."
command -v curl >/dev/null 2>&1 || fail 'curl is required.'
command -v jq >/dev/null 2>&1 || fail 'jq is required.'

[[ "$(git rev-parse --show-toplevel 2>/dev/null)" == "$PWD" ]] || \
  fail 'run this command in the root folder of the checkout.'
commit="$(git rev-parse --verify --quiet "$TAG^{commit}")" || fail "this checkout has no tag $TAG."
[[ "$(git rev-parse HEAD)" == "$commit" ]] || fail "this checkout is not at $TAG. Check out $TAG first."

directory="$PWD/.tooling/published-release/$TAG"
mkdir -p "$directory"
curl --fail --silent --show-error --location --connect-timeout 10 --max-time 60 \
  "https://github.com/$REPOSITORY/releases/download/$TAG/release-manifest.json" \
  --output "$directory/release-manifest.json"

image="$(jq -ser --arg tag "$TAG" --arg commit "$commit" \
  --arg repository "$REPOSITORY" --arg image "$IMAGE" --arg legacy_image "$LEGACY_IMAGE" '
  select(length == 1) | .[0]
  | select(.repository == $repository
    and .tag == $tag and .version == ($tag | ltrimstr("v"))
    and .source.commit == $commit
    and (.image.reference == $image or .image.reference == $legacy_image)
    and (.image.digest | type == "string" and length == 71
      and test("^sha256:[a-f0-9]{64}$")))
  | .image.reference + "@" + .image.digest' \
  "$directory/release-manifest.json")" || fail "the manifest of $TAG does not match this checkout."
[[ -n "$image" ]] || fail "the manifest of $TAG does not match this checkout."

printf 'TIDYNOTEBOOK_IMAGE=%s\n' "$image"
