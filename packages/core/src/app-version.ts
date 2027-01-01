/**
 * The version text of one build, such as `0.39.0+f42ca30f`.
 *
 * It is a SemVer version with build metadata: the number of the release and
 * the first 8 characters of the commit. `main.` marks a build of the main
 * branch, which can be newer than the release of its number. The image build
 * makes the text one time, and the page, the server and the error reports show
 * it unchanged, so a person can search for the text of a screenshot.
 */

/** The version text of a build that names no commit. */
export const developmentVersion = 'development';

/** The version text of a build that is missing or not valid. */
export const unknownVersion = 'unknown';

/** One build: its version text and its full commit. */
export type AppBuild = {
  readonly version: string;
  /** The commit, or `null` for a development build. */
  readonly commit: string | null;
};

const versionNumber =
  /^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/;
const commitPattern = /^[0-9a-f]{40}$/;
const shortCommitLength = 8;

/** Each text that can stand in a version field. */
export const appVersionPattern =
  /^(?:development|unknown|(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}\+(?:main\.)?[0-9a-f]{8})$/;

/** The version text of a commit, for a release or for the main branch. */
export function appVersionText(
  number: string,
  commit: string,
  release: boolean,
): string {
  if (!versionNumber.test(number))
    throw new Error('The version number must be MAJOR.MINOR.PATCH.');
  if (!commitPattern.test(commit))
    throw new Error('The commit must be a full Git commit SHA.');
  return `${number}+${release ? '' : 'main.'}${commit.slice(0, shortCommitLength)}`;
}

/** The number of a version text, without the commit. */
export function appVersionNumber(version: string): string {
  return version.split('+')[0] ?? version;
}

/**
 * The build that a version text and a commit name, or `null` when one is not
 * valid or when the two name different commits.
 */
export function readAppBuild(
  version: unknown,
  commit: unknown,
): AppBuild | null {
  if (commit === undefined || commit === null || commit === '')
    return version === undefined ||
      version === '' ||
      version === developmentVersion
      ? { version: developmentVersion, commit: null }
      : null;
  return typeof version === 'string' &&
    typeof commit === 'string' &&
    appVersionPattern.test(version) &&
    commitPattern.test(commit) &&
    version.slice(-shortCommitLength - 1).replace(/^[.+]/, '') ===
      commit.slice(0, shortCommitLength)
    ? { version, commit }
    : null;
}
