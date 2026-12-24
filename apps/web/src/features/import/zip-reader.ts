/**
 * Reads a ZIP archive on the device, one entry at a time.
 *
 * The archive comes from another app, so nothing in it is trusted. The bounds
 * are the ones of the import of the server: the number of files, the bytes of
 * all files together, and how far an archive can expand. An entry that gives
 * more bytes than it states stops at once. A name is only a text here: the
 * plan of the import decides where a file goes, and nothing writes to a disk.
 */
import { archiveBytesAllowed, archiveEntriesAllowed } from '@tidynotebook/core';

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
const maxExpansionRatio = 200;
const minimumExpansionBytes = 100 * 1024 * 1024;

const damaged = 'This ZIP file is damaged. Make it again, then import it.';
const tooLarge =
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
  check(file.size >= endBytes, 'This file is not a ZIP file.');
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
  throw new ZipRefusedError('This file is not a ZIP file.');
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

/** Whether a file starts as a ZIP archive does. */
export async function isZip(file: Blob): Promise<boolean> {
  if (file.size < endBytes) return false;
  const signature = (await viewOf(file, 0, 4)).getUint32(0, true);
  return signature === localSignature || signature === endSignature;
}

/** The files of an archive, checked, without the folders. */
export async function readZip(file: Blob): Promise<readonly ZipEntry[]> {
  check(archiveBytesAllowed(file.size), tooLarge);
  const { count, start, length } = await directoryOf(file);
  check(archiveEntriesAllowed(count), tooLarge);
  const directory = await viewOf(file, start, length);
  const allowed = Math.max(
    minimumExpansionBytes,
    maxExpansionRatio * file.size,
  );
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
    const packedSize = directory.getUint32(at + 20, true);
    const size = directory.getUint32(at + 24, true);
    const nameLength = directory.getUint16(at + 28, true);
    const next =
      at +
      46 +
      nameLength +
      directory.getUint16(at + 30, true) +
      directory.getUint16(at + 32, true);
    check(next <= length);
    const path = decodeName(
      new Uint8Array(directory.buffer, at + 46, nameLength),
    );
    const offset = directory.getUint32(at + 42, true);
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
    check(archiveBytesAllowed(expanded) && expanded <= allowed, tooLarge);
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

/**
 * The first bytes of an entry, at most `limit` of them and never more than the
 * entry states.
 */
export async function readZipEntry(
  entry: ZipEntry,
  limit = entry.size,
): Promise<Uint8Array<ArrayBuffer>> {
  const wanted = Math.min(limit, entry.size);
  if (entry.method === 0)
    return new Uint8Array(await entry.packed.slice(0, wanted).arrayBuffer());
  const bytes = new Uint8Array(wanted);
  const reader = entry.packed
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  let filled = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (wanted === entry.size) check(filled + value.length <= wanted);
      bytes.set(value.subarray(0, wanted - filled), filled);
      filled += Math.min(value.length, wanted - filled);
      if (filled === wanted && wanted < entry.size) break;
    }
  } catch (error) {
    throw error instanceof ZipRefusedError
      ? error
      : new ZipRefusedError(damaged);
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  check(filled === wanted);
  return bytes;
}
