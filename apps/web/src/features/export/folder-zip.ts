/**
 * Makes one ZIP file of the notes of a folder and the pictures that they show.
 *
 * Each file keeps its path in the workspace, so the links between the notes
 * and to the pictures work after the file is unpacked, and an import puts
 * everything back in its place.
 */
import { maxArchiveEntries } from '@tidynotebook/core';
import {
  convertWikiLinks,
  extractAttachmentRefs,
  wikiLinkResolver,
} from '@tidynotebook/markdown';
import type { LocalFileSummary } from '@tidynotebook/sync';
import { referenceLines } from '../editor/attachment-reader.ts';
import { packBytes, writeZip, type PackedFile } from '../import/zip-writer.ts';

const megabyte = 1_000_000;
/** The browser holds the file until it is saved, also on a phone. */
export const maxFolderBytes = 250 * megabyte;
const readsAtOnce = 4;

/** The download limit of the month stopped a read. */
export class DownloadsPausedError extends Error {}

/** A folder that does not make a file. The message is for the person. */
export class FolderExportRefusedError extends Error {}

export type FolderNote = {
  readonly fileId: string;
  readonly path: string;
  readonly updatedAt?: string | undefined;
};

export type FolderZipPorts = {
  readonly listFiles: () => Promise<readonly LocalFileSummary[]>;
  /** The text of a note. It rejects when the text cannot be read. */
  readonly readText: (fileId: string) => Promise<string>;
  readonly readPicture: (revisionId: string) => Promise<Blob>;
  readonly progress: (
    phase: 'notes' | 'pictures',
    done: number,
    total: number,
  ) => void;
  readonly signal: AbortSignal;
};

export type FolderZip = {
  readonly file: Blob;
  /** One sentence for each reason why something is not in the file. */
  readonly left: readonly string[];
};

const counted = (count: number, one: string): string =>
  count === 1 ? `1 ${one} is` : `${String(count)} ${one}s are`;

function leftLines(
  item: 'note' | 'picture',
  { failed, paused, unknown }: Record<'failed' | 'paused' | 'unknown', number>,
): string[] {
  const line = (count: number, reason: (it: string) => string): string[] =>
    count === 0
      ? []
      : [
          `${counted(count, item)} not in the file, because ${reason(count === 1 ? 'it' : 'they')}.`,
        ];
  return [
    ...line(failed, (it) => `${it} did not load`),
    ...line(paused, () => 'the download limit of this month is used'),
    ...line(unknown, (it) =>
      it === 'it'
        ? 'this workspace does not have it'
        : 'this workspace does not have them',
    ),
  ];
}

/** The name of the ZIP file of a folder. */
export function folderZipName(folder: string): string {
  return `${folder.split('/').at(-1) ?? folder}.zip`;
}

export async function makeFolderZip(
  folder: string,
  listed: readonly FolderNote[],
  ports: FolderZipPorts,
  limit = maxFolderBytes,
): Promise<FolderZip> {
  const { signal } = ports;
  const notes = listed.filter(({ path }) => path.startsWith(`${folder}/`));
  if (notes.length === 0)
    throw new FolderExportRefusedError('This folder has no notes.');

  let bytes = 0;
  let files = 0;
  const pack = async (
    path: string,
    content: Blob,
    isText: boolean,
    updatedAt: string | undefined,
  ): Promise<PackedFile> => {
    bytes += content.size;
    files += 1;
    if (bytes > limit || files > maxArchiveEntries)
      throw new FolderExportRefusedError(
        `This folder is too large for one file. A file can have ${String(limit / megabyte)} MB. Export a smaller folder, or export the workspace in Settings.`,
      );
    const packed = await packBytes(
      path,
      new Uint8Array(await content.arrayBuffer()),
      isText,
      content,
    );
    return updatedAt === undefined
      ? packed
      : { ...packed, modified: new Date(updatedAt) };
  };

  /** Packs the items, some at once, and counts the ones that do not load. */
  async function packAll<Item>(
    phase: 'notes' | 'pictures',
    items: readonly Item[],
    packOne: (item: Item) => Promise<PackedFile>,
  ) {
    const packed: (PackedFile | undefined)[] = items.map(() => undefined);
    let next = 0;
    let done = 0;
    let failed = 0;
    let paused = 0;
    const work = async (): Promise<void> => {
      for (let at = next++; at < items.length; at = next++) {
        signal.throwIfAborted();
        const item = items[at];
        if (item === undefined) return;
        if (paused > 0) paused += 1;
        else
          try {
            packed[at] = await packOne(item);
          } catch (error) {
            signal.throwIfAborted();
            if (error instanceof FolderExportRefusedError) throw error;
            if (error instanceof DownloadsPausedError) paused += 1;
            else failed += 1;
          }
        done += 1;
        ports.progress(phase, done, items.length);
      }
    };
    ports.progress(phase, 0, items.length);
    await Promise.all(Array.from({ length: readsAtOnce }, work));
    return {
      packed: packed.filter((file) => file !== undefined),
      failed,
      paused,
    };
  }

  const pictureFiles = (await ports.listFiles()).filter(
    ({ kind, deleted }) => kind === 'attachment' && !deleted,
  );
  const resolve = wikiLinkResolver(pictureFiles.map(({ path }) => path));
  const shownPaths = new Set<string>();
  const shownRevisions = new Set<string>();
  const texts = await packAll('notes', notes, async (note) => {
    const text = await ports.readText(note.fileId);
    // The file keeps the text of the person. Only this look for pictures reads
    // `![[map.png]]` as a normal picture.
    const plain = convertWikiLinks(text, note.path, resolve).text;
    for (const { targetPath, revisionId } of referenceLines(plain) === null
      ? []
      : extractAttachmentRefs(plain, note.path)) {
      if (revisionId !== null) shownRevisions.add(revisionId);
      else if (targetPath !== null) shownPaths.add(targetPath);
    }
    return pack(note.path, new Blob([text]), true, note.updatedAt);
  });

  if (texts.packed.length === 0) {
    if (texts.paused > 0)
      throw new FolderExportRefusedError(
        'The download limit of this month is used. Downloads start again next month.',
      );
    throw new Error('No note of the folder loaded.');
  }

  const wanted = new Map<string, { revision: string; updatedAt: string }>();
  let unknown = 0;
  if (shownPaths.size + shownRevisions.size > 0) {
    const byPath = new Map(pictureFiles.map((file) => [file.path, file]));
    const byRevision = new Map(
      pictureFiles.map((file) => [file.acceptedHeadRevisionId, file]),
    );
    for (const file of [
      ...[...shownPaths].map((path) => byPath.get(path)),
      ...[...shownRevisions].map((id) => byRevision.get(id)),
    ]) {
      const revision =
        file?.localHeadRevisionId ?? file?.acceptedHeadRevisionId ?? null;
      if (file === undefined || revision === null) unknown += 1;
      else wanted.set(file.path, { revision, updatedAt: file.updatedAt });
    }
  }
  const pictures = await packAll(
    'pictures',
    [...wanted],
    async ([path, { revision, updatedAt }]) =>
      pack(path, await ports.readPicture(revision), false, updatedAt),
  );
  signal.throwIfAborted();
  return {
    file: writeZip([...texts.packed, ...pictures.packed]),
    left: [
      ...leftLines('note', { ...texts, unknown: 0 }),
      ...leftLines('picture', { ...pictures, unknown }),
    ],
  };
}
