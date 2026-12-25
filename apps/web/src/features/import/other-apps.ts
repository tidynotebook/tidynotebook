/** Markdown notes from the files of the apps that the import knows. */
import { maxArchiveEntries } from '@tidynotebook/core';
import { fromBear } from './bear.ts';
import { fromEvernote } from './evernote.ts';
import { fromHtml } from './html.ts';
import { fromKeep } from './keep.ts';
import { fromNotion } from './notion.ts';
import type { SourceFile } from './sources.ts';
import { tooManyFiles, ZipRefusedError } from './zip-reader.ts';

/** An export of this app has this file. */
const ownManifest = /(?:^|\/)\.tidynotebook\/manifest\.json$/;

/** The lock that Word keeps beside an open file has this name too. */
const wordFile = /(?:^|\/)(?!~\$)[^/]+\.doc[xm]?$/i;

/** The converter loads only for an import with a file of Word. */
async function fromWord(
  files: readonly SourceFile[],
  signal: AbortSignal | undefined,
): Promise<readonly SourceFile[]> {
  const isWord = ({ path, refused }: SourceFile) =>
    refused === undefined && wordFile.test(path);
  if (!files.some(isWord)) return files;
  const { filesOfWord } = await import('./word.ts');
  const converted: SourceFile[] = [];
  for (const file of files) {
    signal?.throwIfAborted();
    converted.push(
      ...(isWord(file) ? await filesOfWord(file, signal) : [file]),
    );
  }
  return converted;
}

/**
 * The files with a note for each note of an app that is known. Each archive
 * decides for itself, and an export of this app comes back as it was.
 */
export async function fromOtherApps(
  files: readonly SourceFile[],
  signal?: AbortSignal,
): Promise<readonly SourceFile[]> {
  const converted: SourceFile[] = [];
  for (const group of Map.groupBy(files, (file) => file.origin).values()) {
    const own = group.some(({ path }) => ownManifest.test(path));
    const notes = own
      ? group
      : await fromWord(
          fromNotion(
            await fromHtml(
              await fromEvernote(await fromKeep(await fromBear(group)), signal),
              signal,
            ),
          ),
          signal,
        );
    for (const file of notes) converted.push(file);
    // One file of Evernote can hold many notes.
    if (converted.length > maxArchiveEntries)
      throw new ZipRefusedError(tooManyFiles);
  }
  return converted;
}
