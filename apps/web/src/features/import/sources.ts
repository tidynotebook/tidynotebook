/** The files of an import, from chosen files, a folder, a drop or an archive. */
import { maxArchiveEntries } from '@tidynotebook/core';
import { toolEntry } from '@tidynotebook/markdown';
import {
  isZip,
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
  readonly path: string;
  readonly size: number;
  readonly read: () => Promise<Uint8Array<ArrayBuffer>>;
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
    read: async () => new Uint8Array(await file.arrayBuffer()),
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

/** Reads the list of the files. The content of each one is read later. */
export async function readSource(input: ImportInput): Promise<ImportSource> {
  const files: SourceFile[] = [];
  for (const folder of input.folders ?? [])
    files.push(...(await filesOfFolder(folder)));
  for (const file of input.files) {
    if (
      file.name.toLowerCase().endsWith('.zip') &&
      (input.files.length === 1 || (await isZip(file)))
    )
      for (const entry of await readZip(file))
        files.push({
          path: entry.path,
          size: entry.size,
          read: () => readZipEntry(entry),
          entry,
        });
    else files.push(ofFile(file, file.webkitRelativePath || file.name));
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
    files,
  };
}
