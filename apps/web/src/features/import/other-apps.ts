/** Markdown notes from the files of the apps that the import knows. */
import { fromKeep } from './keep.ts';
import { fromNotion } from './notion.ts';
import type { SourceFile } from './sources.ts';

/** An export of this app has this file. */
const ownManifest = /(?:^|\/)\.tidynotebook\/manifest\.json$/;

/**
 * The files with a note for each note of an app that is known. Each archive
 * decides for itself, and an export of this app comes back as it was.
 */
export async function fromOtherApps(
  files: readonly SourceFile[],
): Promise<readonly SourceFile[]> {
  const converted: SourceFile[] = [];
  for (const group of Map.groupBy(files, (file) => file.origin).values()) {
    const own = group.some(({ path }) => ownManifest.test(path));
    const notes = own ? group : fromNotion(await fromKeep(group));
    for (const file of notes) converted.push(file);
  }
  return converted;
}
