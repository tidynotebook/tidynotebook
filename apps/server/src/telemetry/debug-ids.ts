/**
 * The debug IDs of the browser scripts that this server serves (record 0264).
 *
 * The web build writes them into `debug-ids.json` beside the served
 * directory, so they belong to the build of this image and its release. The
 * server adds them to a browser report, and Sentry finds the source map of
 * each frame by them. The browser never names an ID.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** The debug IDs of the built scripts, by the name of the script. */
export type DebugIds = ReadonlyMap<string, string>;

/** The name of a built script in the `assets` directory. */
export const scriptName = /^[\w.-]+\.js$/;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The IDs of one manifest. An entry that does not parse is left out. */
export function parseDebugIds(text: string): DebugIds {
  let manifest: unknown;
  try {
    manifest = JSON.parse(text);
  } catch {
    return new Map();
  }
  if (typeof manifest !== 'object' || manifest === null) return new Map();
  return new Map(
    Object.entries(manifest).filter(
      (entry): entry is [string, string] =>
        scriptName.test(entry[0]) &&
        typeof entry[1] === 'string' &&
        uuid.test(entry[1]),
    ),
  );
}

/**
 * The IDs of the build in `webDist`, or none when the build has no manifest,
 * as a build before the manifest has none.
 */
export function readDebugIds(webDist: string | null): DebugIds {
  if (webDist === null) return new Map();
  try {
    return parseDebugIds(
      readFileSync(resolve(webDist, '..', 'debug-ids.json'), 'utf8'),
    );
  } catch {
    return new Map();
  }
}
