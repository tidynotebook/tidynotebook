/**
 * The build that the web build writes into `index.html`.
 *
 * This module runs in the build and never reaches a browser.
 */
import {
  appVersionNumber,
  readAppBuild,
  type AppBuild,
} from '@tidynotebook/core';

/** The build of this run. A text and a commit that differ stop the build. */
export function environmentBuild(
  environment: Readonly<Record<string, string | undefined>>,
): AppBuild {
  const build = readAppBuild(
    environment['TIDYNOTEBOOK_BUILD_VERSION'],
    environment['TIDYNOTEBOOK_BUILD_COMMIT'],
  );
  if (build === null)
    throw new Error(
      'TIDYNOTEBOOK_BUILD_VERSION and TIDYNOTEBOOK_BUILD_COMMIT must name one commit. Make the version with node tools/release/app-version.mjs.',
    );
  return build;
}

/** The shell document with the build in its two placeholders. */
export function withBuild(html: string, build: AppBuild): string {
  return html
    .replaceAll('__TIDYNOTEBOOK_VERSION__', build.version)
    .replaceAll('__TIDYNOTEBOOK_COMMIT__', build.commit ?? '');
}

/**
 * The shell document without the commit of its build.
 *
 * The name of the offline cache comes from the built files. With the commit in
 * it, each deployment asks a person to update, also when the web files are
 * the same. The number of the release stays.
 */
export function withoutCommit(html: string, build: AppBuild): string {
  return build.commit === null
    ? html
    : html
        .replaceAll(build.version, appVersionNumber(build.version))
        .replaceAll(build.commit, '');
}
