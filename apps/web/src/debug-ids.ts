/**
 * The debug IDs of the built scripts (record 0264).
 *
 * Sentry resolves a browser stack trace by the debug ID of each script. The
 * build writes the ID into the hidden source map of the script and into a
 * manifest beside the served directory, and it leaves the script itself as
 * it is: a debug ID snippet in each script costs more than the first-screen
 * budget allows. The server adds the IDs of its own manifest to a report.
 * `tools/release/upload-source-maps.mjs` uploads the scripts and the maps unchanged,
 * with `--no-rewrite`, and the Sentry CLI reads the ID of each script from its
 * map.
 */
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

/** The manifest of the debug IDs, beside the served directory. */
export const debugIdManifestName = 'debug-ids.json';

/**
 * The debug ID of one script, a UUID taken from the SHA-256 of its bytes, so
 * the same build always gives the same IDs.
 */
export function debugIdOf(bytes: Uint8Array): string {
  const hex = createHash('sha256').update(bytes).digest('hex');
  // The version and the variant digits make a valid UUID of version 4.
  const variant = ((parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/** The text of a source map with the debug ID of its script. */
export function mapWithDebugId(mapText: string, id: string): string {
  const map: unknown = JSON.parse(mapText);
  if (typeof map !== 'object' || map === null || Array.isArray(map))
    throw new Error('A source map is not a JSON object.');
  return JSON.stringify({ ...map, debug_id: id });
}

/**
 * Writes the debug ID of each script that has a source map into the map,
 * and returns the IDs by the name of the script. A script stays unchanged.
 */
export async function writeDebugIds(
  assets: string,
): Promise<Record<string, string>> {
  const names = new Set(await readdir(assets));
  const manifest: Record<string, string> = {};
  for (const name of [...names].sort()) {
    if (!name.endsWith('.js') || !names.has(`${name}.map`)) continue;
    const id = debugIdOf(await readFile(resolve(assets, name)));
    const mapPath = resolve(assets, `${name}.map`);
    await writeFile(
      mapPath,
      mapWithDebugId(await readFile(mapPath, 'utf8'), id),
    );
    manifest[name] = id;
  }
  return manifest;
}

/**
 * Writes the debug IDs after the build has written its files. The manifest
 * goes beside the output directory, so the server never serves it.
 */
export function debugIds(): Plugin {
  let outDir = '';
  return {
    name: 'tidynotebook-debug-ids',
    apply: 'build',
    configResolved(config): void {
      outDir = resolve(config.root, config.build.outDir);
    },
    async writeBundle(): Promise<void> {
      const manifest = await writeDebugIds(resolve(outDir, 'assets'));
      await writeFile(
        resolve(outDir, '..', debugIdManifestName),
        `${JSON.stringify(manifest, null, 2)}\n`,
      );
    },
  };
}
