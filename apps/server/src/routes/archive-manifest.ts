import { missingPicturesPath } from '@tidynotebook/markdown';
import { readProperty } from '../values.ts';

export const manifestPath = '.tidynotebook/manifest.json';
export const tasksPath = '.tidynotebook/tasks.json';
const format = 'tidynotebook-workspace';

export function workspaceManifest(tasks: boolean): Buffer {
  const entries = tasks ? [manifestPath, tasksPath] : [manifestPath];
  return Buffer.from(JSON.stringify({ format, version: 1, entries }) + '\n');
}

/**
 * The entries of an archive that an import does not take as notes. The manifest
 * does not name the text about missing pictures, because an older server
 * refuses a manifest with an entry that it does not know.
 */
export function manifestEntries(bytes: Buffer): ReadonlySet<string> {
  try {
    const parsed: unknown = JSON.parse(bytes.toString('utf8'));
    const entries = readProperty(parsed, 'entries');
    if (
      readProperty(parsed, 'format') === format &&
      readProperty(parsed, 'version') === 1 &&
      Array.isArray(entries) &&
      entries.includes(manifestPath) &&
      entries.every(
        (name: unknown) => name === manifestPath || name === tasksPath,
      )
    )
      return new Set([
        ...entries.filter(
          (name: unknown): name is string => typeof name === 'string',
        ),
        missingPicturesPath,
      ]);
  } catch {
    // A file with the same name can belong to a different application.
  }
  return new Set();
}
