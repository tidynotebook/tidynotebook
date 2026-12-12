/** The address of the core image and the version of a release tag. */
import assert from 'node:assert/strict';

export const repository = 'tidynotebook/tidynotebook';
export const image = 'ghcr.io/' + repository;

/** @param {string} ref */
export function versionFromRef(ref) {
  const match =
    /^refs\/tags\/v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/.exec(ref);
  assert.ok(match?.[1], 'Use a stable vMAJOR.MINOR.PATCH tag.');
  return match[1];
}
