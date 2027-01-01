/**
 * The build of the open page, which the web build writes into `index.html`.
 *
 * The page keeps the document that it started with, so an open page names its
 * own build also after the server got a newer one.
 */
export function pageBuild(): {
  readonly version: string | undefined;
  readonly commit: string | undefined;
} {
  const { version, commit } = document.documentElement.dataset;
  return { version, commit };
}
