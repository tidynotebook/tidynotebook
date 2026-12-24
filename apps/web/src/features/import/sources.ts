/** The files of an import, from chosen files, a folder, a drop or an archive. */
import { maxArchiveEntries } from '@tidynotebook/core';
import { toolEntry } from '@tidynotebook/markdown';
import { fromEvernote } from './evernote.ts';
import { fromHtml } from './html.ts';
import { fromKeep } from './keep.ts';
import { fromNotion } from './notion.ts';
import {
  readZip,
  readZipEntry,
  type ZipEntry,
  ZipRefusedError,
} from './zip-reader.ts';

const tooManyFiles =
  'There are too many files for one import. Import one folder at a time.';

/** What a person chose or dropped. */
export type ImportInput = {
  readonly files: readonly File[];
  /** The folders of a drop. The browser gives them only during the drop. */
  readonly folders?: readonly FileSystemDirectoryEntry[];
};

export type SourceFile = {
  /** The path in the source, which the links of its notes use. */
  readonly path: string;
  /** The path to store, when the other app gave the file a different one. */
  readonly name?: string;
  readonly size: number;
  /**
   * The archive that holds the file, or 0 for a file of the disk. A link opens
   * a file of its own origin.
   */
  readonly origin: number;
  /** A ZIP file that did not open, or a note in the trash of its app. */
  readonly refused?: 'zip' | 'trash';
  readonly read: () => Promise<Uint8Array<ArrayBuffer>>;
  /** The file of the disk, which can go on without a copy in memory. */
  readonly file?: Blob;
  /** The entry of an archive, whose packed bytes can go on unchanged. */
  readonly entry?: ZipEntry;
};

export type ImportSource = {
  /** The name of what was chosen, for the name of a new folder. */
  readonly name: string;
  readonly files: readonly SourceFile[];
};

function ofFile(file: File, path: string): SourceFile {
  return {
    path,
    size: file.size,
    origin: 0,
    file,
    read: async () => new Uint8Array(await file.arrayBuffer()),
  };
}

function ofEntry(entry: ZipEntry, origin: number): SourceFile {
  return {
    path: entry.path,
    size: entry.size,
    origin,
    read: () => readZipEntry(entry),
    entry,
  };
}

function fileOf(entry: FileSystemFileEntry): Promise<File> {
  return new Promise((resolve, reject) => entry.file(resolve, reject));
}

function isFolder(entry: FileSystemEntry): entry is FileSystemDirectoryEntry {
  return entry.isDirectory;
}

function isFile(entry: FileSystemEntry): entry is FileSystemFileEntry {
  return entry.isFile;
}

/** One page of a folder. The browser gives an empty page after the last one. */
function nextEntries(
  reader: FileSystemDirectoryReader,
): Promise<readonly FileSystemEntry[]> {
  return new Promise((resolve, reject) => reader.readEntries(resolve, reject));
}

async function filesOfFolder(
  folder: FileSystemDirectoryEntry,
): Promise<readonly SourceFile[]> {
  const files: SourceFile[] = [];
  const waiting = [folder];
  for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
    const reader = next.createReader();
    for (;;) {
      const page = await nextEntries(reader);
      if (page.length === 0) break;
      for (const entry of page) {
        const path = entry.fullPath.replace(/^\//, '');
        if (isFile(entry)) files.push(ofFile(await fileOf(entry), path));
        else if (isFolder(entry) && !toolEntry(`${path}/x`))
          waiting.push(entry);
      }
      if (files.length > maxArchiveEntries) return files;
    }
  }
  return files;
}

/**
 * The files of an archive. Notion puts its export into ZIP files inside one ZIP
 * file, so an archive of only ZIP files opens too. The parts of one export link
 * to each other.
 */
async function filesOfZip(
  zip: Blob,
  nextOrigin: () => number,
): Promise<readonly SourceFile[]> {
  const entries = await readZip(zip);
  const inner = entries.filter(({ path }) => !toolEntry(path));
  const origin = nextOrigin();
  if (
    inner.length === 0 ||
    inner.some(({ path }) => !path.toLowerCase().endsWith('.zip'))
  )
    return entries.map((entry) => ofEntry(entry, origin));
  const parts = inner.every(({ path }) => /-Part-\d+\.zip$/i.test(path));
  const files: SourceFile[] = [];
  for (const [index, entry] of inner.entries()) {
    const own = parts || index === 0 ? origin : nextOrigin();
    try {
      const opened = await readZip(
        entry.method === 0
          ? entry.packed
          : new Blob([await readZipEntry(entry)]),
      );
      files.push(...opened.map((file) => ofEntry(file, own)));
    } catch (error) {
      if (inner.length === 1 || !(error instanceof ZipRefusedError))
        throw error;
      files.push({ ...ofEntry(entry, own), refused: 'zip' });
    }
  }
  return files;
}

/** The files with a Markdown note for each note of an app that is known. */
async function fromOtherApps(
  files: readonly SourceFile[],
): Promise<readonly SourceFile[]> {
  return fromNotion(await fromHtml(await fromEvernote(await fromKeep(files))));
}

/** Reads the list of the files. The content of each one is read later. */
export async function readSource(input: ImportInput): Promise<ImportSource> {
  const files: SourceFile[] = [];
  for (const folder of input.folders ?? [])
    files.push(...(await filesOfFolder(folder)));
  let origin = 0;
  for (const file of input.files) {
    // A ZIP file inside a chosen folder is a file of that folder.
    if (
      file.webkitRelativePath !== '' ||
      !file.name.toLowerCase().endsWith('.zip')
    ) {
      files.push(ofFile(file, file.webkitRelativePath || file.name));
      continue;
    }
    try {
      files.push(...(await filesOfZip(file, () => (origin += 1))));
    } catch (error) {
      const alone = input.files.length === 1 && files.length === 0;
      if (alone || !(error instanceof ZipRefusedError)) throw error;
      files.push({ ...ofFile(file, file.name), refused: 'zip' });
    }
  }
  if (files.length > maxArchiveEntries) throw new ZipRefusedError(tooManyFiles);
  const first =
    input.folders?.[0]?.name ??
    input.files[0]?.webkitRelativePath.split('/')[0] ??
    '';
  return {
    name:
      first ||
      (input.files.length === 1
        ? (input.files[0]?.name.replace(/\.[^.]+$/, '') ?? '')
        : ''),
    files: await fromOtherApps(files),
  };
}
