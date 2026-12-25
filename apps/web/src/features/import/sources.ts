/** The files of an import, from chosen files, a folder, a drop or an archive. */
import { maxArchiveEntries } from '@tidynotebook/core';
import { toolEntry } from '@tidynotebook/markdown';
import { withExportedTasks, type ExportedTasks } from './exported-tasks.ts';
import { fromOtherApps } from './other-apps.ts';
import {
  readZip,
  readZipEntry,
  type ZipEntry,
  ZipRefusedError,
  tooManyFiles,
} from './zip-reader.ts';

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
  /** Why the file stays out, when that is known before the plan. */
  readonly refused?:
    | 'zip'
    | 'trash'
    | 'damaged'
    | 'pixels'
    | 'size'
    | 'limits'
    | 'word'
    | 'password'
    | 'large'
    | 'no-text'
    | 'tasks';
  /** The parts of the file that do not come into its note. */
  readonly extras?: readonly string[];
  /**
   * Where a long note has parts that stand alone, so that the page can answer
   * between two of them.
   */
  readonly breaks?: readonly number[];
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
  /** The to-dos of an export of this app. */
  readonly tasks?: ExportedTasks | undefined;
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

/** The files of an import. It stops at the limit, before a list gets long. */
class SourceList {
  readonly files: SourceFile[] = [];

  add(files: Iterable<SourceFile>): void {
    for (const file of files) {
      if (this.files.length === maxArchiveEntries)
        throw new ZipRefusedError(tooManyFiles);
      this.files.push(file);
    }
  }
}

/** The name of an export in parts. Its files link to each other. */
const exportInParts = /^(?:(.+)-Part-\d+|(takeout-.+)-\d{3})\.zip$/i;

class Origins {
  private last = 0;
  private readonly exports = new Map<string, number>();

  /** A number for the archive, or the one of the first part of its export. */
  of(path: string): number {
    const [, notion, takeout] =
      exportInParts.exec(path.slice(path.lastIndexOf('/') + 1)) ?? [];
    const name = (notion ?? takeout)?.toLowerCase();
    const known = name === undefined ? undefined : this.exports.get(name);
    if (known !== undefined) return known;
    this.last += 1;
    if (name !== undefined) this.exports.set(name, this.last);
    return this.last;
  }
}

/** A backup of Bear and a TextPack are ZIP files with another name. */
const isZip = (path: string) => /\.(?:zip|bear2?bk|textpack)$/i.test(path);

/**
 * Adds the files of an archive. Notion puts its export into ZIP files inside
 * one ZIP file, so an archive of only ZIP files opens too.
 */
async function addZip(
  zip: Blob,
  name: string,
  list: SourceList,
  origins: Origins,
): Promise<void> {
  const entries = await readZip(zip);
  const inner = entries.filter(({ path }) => !toolEntry(path));
  if (inner.length === 0 || !inner.every(({ path }) => isZip(path))) {
    const origin = origins.of(name);
    list.add(entries.map((entry) => ofEntry(entry, origin)));
    return;
  }
  for (const entry of inner) {
    const origin = origins.of(entry.path);
    let opened: readonly ZipEntry[];
    try {
      opened = await readZip(
        entry.method === 0
          ? entry.packed
          : new Blob([await readZipEntry(entry)]),
      );
    } catch (error) {
      if (inner.length === 1 || !(error instanceof ZipRefusedError))
        throw error;
      list.add([{ ...ofEntry(entry, origin), refused: 'zip' }]);
      continue;
    }
    list.add(opened.map((file) => ofEntry(file, origin)));
  }
}

/** Reads the list of the files. The content of each one is read later. */
export async function readSource(
  input: ImportInput,
  signal?: AbortSignal,
): Promise<ImportSource> {
  const list = new SourceList();
  const origins = new Origins();
  for (const folder of input.folders ?? [])
    list.add(await filesOfFolder(folder));
  for (const file of input.files) {
    signal?.throwIfAborted();
    // A ZIP file inside a chosen folder is a file of that folder.
    if (file.webkitRelativePath !== '' || !isZip(file.name)) {
      list.add([ofFile(file, file.webkitRelativePath || file.name)]);
      continue;
    }
    const before = list.files.length;
    try {
      await addZip(file, file.name, list, origins);
    } catch (error) {
      const alone = input.files.length === 1 && before === 0;
      const full = list.files.length === maxArchiveEntries;
      if (alone || full || !(error instanceof ZipRefusedError)) throw error;
      list.add([{ ...ofFile(file, file.name), refused: 'zip' }]);
    }
  }
  const { files, tasks } = await withExportedTasks(list.files);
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
    files: await fromOtherApps(files, signal),
    tasks,
  };
}
