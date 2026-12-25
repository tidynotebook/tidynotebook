/**
 * Reads a ZIP archive on the device, one entry at a time.
 *
 * The archive comes from another app, so nothing in it is trusted. The bounds
 * are the ones of the import of the server: the number of files, the bytes of
 * all files together, and how far an archive can expand. An entry that gives
 * more bytes than it states stops at once. A name is only a text here: the
 * plan of the import decides where a file goes, and nothing writes to a disk.
 */
import {
  archiveBytesAllowed,
  archiveEntriesAllowed,
  archiveExpansionAllowed,
  crc32,
} from '@tidynotebook/core';

export type ZipEntry = {
  readonly path: string;
  /** The bytes that the entry states for its content. */
  readonly size: number;
  readonly crc: number;
  /** 0 for a stored entry, 8 for a deflated one. */
  readonly method: number;
  /** The bytes of the entry as the archive holds them. */
  readonly packed: Blob;
};

/** An archive that this reader refuses. The message is for the person. */
export class ZipRefusedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipRefusedError';
  }
}

const endSignature = 0x06054b50;
const centralSignature = 0x02014b50;
const localSignature = 0x04034b50;
const endBytes = 22;
const maxCommentBytes = 0xffff;

export const tooManyFiles =
  'There are too many files for one import. Import one folder at a time.';
const damaged =
  'This ZIP file is damaged or not complete. Make it again, then import it.';
const notZip = 'This file is not a ZIP file.';
export const tooLarge =
  'This ZIP file is too large. Put the files in smaller ZIP files and import each one.';

function check(condition: boolean, message = damaged): asserts condition {
  if (!condition) throw new ZipRefusedError(message);
}

async function viewOf(
  file: Blob,
  start: number,
  length: number,
): Promise<DataView> {
  const buffer = await file.slice(start, start + length).arrayBuffer();
  check(buffer.byteLength === length);
  return new DataView(buffer);
}

/** The place and the size of the directory, from the end of the archive. */
async function directoryOf(
  file: Blob,
): Promise<{ count: number; start: number; length: number }> {
  check(file.size >= endBytes, notZip);
  const tail = Math.min(file.size, endBytes + maxCommentBytes);
  const view = await viewOf(file, file.size - tail, tail);
  for (let at = tail - endBytes; at >= 0; at -= 1) {
    if (view.getUint32(at, true) !== endSignature) continue;
    const count = view.getUint16(at + 10, true);
    const length = view.getUint32(at + 12, true);
    const start = view.getUint32(at + 16, true);
    // These marks say that the real numbers are in a ZIP64 record.
    check(count !== 0xffff && start !== 0xffffffff, tooLarge);
    check(start + length <= file.size);
    return { count, start, length };
  }
  const start = await viewOf(file, 0, 4);
  throw new ZipRefusedError(
    start.getUint32(0, true) === localSignature ? damaged : notZip,
  );
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

/** A name in UTF-8, or in the encoding of an older Windows tool. */
function decodeName(bytes: Uint8Array): string {
  let name: string;
  try {
    name = utf8.decode(bytes);
  } catch {
    name = new TextDecoder('windows-1252').decode(bytes);
  }
  return name.replaceAll('\\', '/');
}

/**
 * The numbers of an entry. A tool that does not know the size of its files at
 * the start, such as the one of Bear, puts each number in a ZIP64 record and a
 * mark at its usual place. The record has only the marked ones, in this order.
 */
function largeNumbers(
  directory: DataView,
  numbers: readonly number[],
  from: number,
  to: number,
): readonly number[] {
  if (!numbers.includes(0xffffffff)) return numbers;
  let at = from;
  while (at + 4 <= to && directory.getUint16(at, true) !== 1)
    at += 4 + directory.getUint16(at + 2, true);
  check(at + 4 <= to);
  const end = Math.min(to, at + 4 + directory.getUint16(at + 2, true));
  at += 4;
  return numbers.map((number) => {
    if (number !== 0xffffffff) return number;
    check(at + 8 <= end);
    const large = Number(directory.getBigUint64(at, true));
    at += 8;
    return large;
  });
}

/** The files of an archive, checked, without the folders. */
export async function readZip(file: Blob): Promise<readonly ZipEntry[]> {
  check(archiveBytesAllowed(file.size), tooLarge);
  const { count, start, length } = await directoryOf(file);
  check(archiveEntriesAllowed(count), tooLarge);
  const directory = await viewOf(file, start, length);
  let expanded = 0;
  let at = 0;
  let before = 0;
  const found: (Omit<ZipEntry, 'packed'> & {
    readonly offset: number;
    readonly packedSize: number;
  })[] = [];
  for (let index = 0; index < count; index += 1) {
    check(
      at + 46 <= length && directory.getUint32(at, true) === centralSignature,
    );
    const flags = directory.getUint16(at + 8, true);
    const method = directory.getUint16(at + 10, true);
    const crc = directory.getUint32(at + 16, true);
    const nameLength = directory.getUint16(at + 28, true);
    const extra = at + 46 + nameLength;
    const extraEnd = extra + directory.getUint16(at + 30, true);
    const next = extraEnd + directory.getUint16(at + 32, true);
    check(next <= length);
    const [size = 0, packedSize = 0, offset = 0] = largeNumbers(
      directory,
      [at + 24, at + 20, at + 42].map((place) =>
        directory.getUint32(place, true),
      ),
      extra,
      extraEnd,
    );
    const path = decodeName(
      new Uint8Array(directory.buffer, at + 46, nameLength),
    );
    at = next;
    if (path.endsWith('/')) continue;
    check(
      (flags & 1) === 0,
      'This ZIP file has a password. Make one without a password, then import it.',
    );
    check(
      method === 0 || method === 8,
      'This ZIP file uses a compression that the app cannot read. Make the ZIP file again with a different tool.',
    );
    check(method !== 0 || packedSize === size);
    expanded += size;
    check(archiveExpansionAllowed(expanded, file.size), tooLarge);
    found.push({ path, size, crc, method, offset, packedSize });
  }
  const entries: ZipEntry[] = [];
  // Entries that share their bytes expand many times for the cost of one.
  for (const entry of found.sort((left, right) => left.offset - right.offset)) {
    const local = await viewOf(file, entry.offset, 30);
    check(local.getUint32(0, true) === localSignature);
    const data =
      entry.offset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    check(entry.offset >= before && data + entry.packedSize <= start);
    before = data + entry.packedSize;
    const { path, size, crc, method } = entry;
    entries.push({
      path,
      size,
      crc,
      method,
      packed: file.slice(data, before),
    });
  }
  return entries;
}

/** The content of an entry, or a refusal when it is not what the entry states. */
export async function readZipEntry(
  entry: ZipEntry,
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = await expanded(entry);
  check(bytes.length === entry.size && crc32(bytes) === entry.crc);
  return bytes;
}

async function expanded(entry: ZipEntry): Promise<Uint8Array<ArrayBuffer>> {
  if (entry.method === 0)
    return new Uint8Array(await entry.packed.arrayBuffer());
  const bytes = new Uint8Array(entry.size);
  const reader = entry.packed
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  let filled = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return bytes.subarray(0, filled);
      check(filled + value.length <= entry.size);
      bytes.set(value, filled);
      filled += value.length;
    }
  } catch (error) {
    throw error instanceof ZipRefusedError
      ? error
      : new ZipRefusedError(damaged);
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}
