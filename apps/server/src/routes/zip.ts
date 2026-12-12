/**
 * A small ZIP writer for the export operations.
 *
 * The archive stores every entry uncompressed. A note is text that the person
 * asked to take away, and a stored entry needs no compressor state, so the
 * writer is a few record layouts and a checksum that `node:zlib` already
 * supplies. That keeps the export free of a third party archive library.
 *
 * The archive is produced as a stream: one entry is held in memory at a time,
 * and the writer can stream a planned entry with a known size and checksum.
 * The central directory follows the entries, exactly as the format
 * prescribes. The format used here is the original one, not ZIP64, so an
 * archive is limited to `maxArchiveEntries` entries and to 4 GiB. A larger
 * export is refused rather than written wrong.
 */
import { Buffer } from 'node:buffer';
import { Readable } from 'node:stream';
import { crc32 } from 'node:zlib';
import { maxArchiveBytes, maxArchiveEntries } from '@tidynotebook/core';
import { ExportTooLargeError } from '../plugins/problem.ts';

/** The sentence of the byte bound of one archive. */
function megabytes(): string {
  return `One zip archive holds ${String(Math.floor(maxArchiveBytes / (1024 * 1024)))} MiB at the most.`;
}

/** One stored file of the archive. */
export type ZipEntry = {
  /** The path inside the archive, with `/` separators and no leading slash. */
  readonly path: string;

  /** The modification instant that the archive records. */
  readonly modified: Date;
} & (
  | { readonly bytes: Buffer }
  | {
      readonly size: number;
      readonly checksum: number;
      readonly chunks: AsyncIterable<Buffer>;
    }
);

/**
 * The refusal of an archive past a bound of the format.
 *
 * The bounds are `maxArchiveEntries` and `maxArchiveBytes` of
 * `@tidynotebook/core`, which the import reader reads too, so an archive that this
 * writer writes is an archive that an import takes (issue 243).
 */
function tooLarge(detail: string): ExportTooLargeError {
  return new ExportTooLargeError(
    `${detail} Move some notes to another workspace, then export each workspace.`,
  );
}

/** Stored, not deflated. The reader needs no compressor for such an entry. */
const stored = 0;
/** Version 2.0 of the format, which is what a stored entry needs. */
const version = 20;
/** Bit 11 states that the file name is UTF-8. */
const utf8Names = 0x0800;

/** The MS-DOS date and time of one instant, as the format records it. */
function dosStamp(at: Date): { readonly date: number; readonly time: number } {
  const year = at.getUTCFullYear();
  // The format counts years from 1980 and cannot record anything earlier.
  if (year < 1980) return { date: (1 << 5) | 1, time: 0 };
  return {
    date:
      ((year - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
    time:
      (at.getUTCHours() << 11) |
      (at.getUTCMinutes() << 5) |
      Math.floor(at.getUTCSeconds() / 2),
  };
}

/** The local header that comes before the bytes of one entry. */
function localHeader(
  name: Buffer,
  checksum: number,
  size: number,
  stamp: { readonly date: number; readonly time: number },
): Buffer {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x0403_4b50, 0);
  header.writeUInt16LE(version, 4);
  header.writeUInt16LE(utf8Names, 6);
  header.writeUInt16LE(stored, 8);
  header.writeUInt16LE(stamp.time, 10);
  header.writeUInt16LE(stamp.date, 12);
  header.writeUInt32LE(checksum, 14);
  header.writeUInt32LE(size, 18);
  header.writeUInt32LE(size, 22);
  header.writeUInt16LE(name.length, 26);
  return Buffer.concat([header, name]);
}

/** The central directory record of one entry. */
function centralHeader(
  name: Buffer,
  checksum: number,
  size: number,
  offset: number,
  stamp: { readonly date: number; readonly time: number },
): Buffer {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x0201_4b50, 0);
  header.writeUInt16LE(version, 4);
  header.writeUInt16LE(version, 6);
  header.writeUInt16LE(utf8Names, 8);
  header.writeUInt16LE(stored, 10);
  header.writeUInt16LE(stamp.time, 12);
  header.writeUInt16LE(stamp.date, 14);
  header.writeUInt32LE(checksum, 16);
  header.writeUInt32LE(size, 20);
  header.writeUInt32LE(size, 24);
  header.writeUInt16LE(name.length, 28);
  header.writeUInt32LE(offset, 42);
  return Buffer.concat([header, name]);
}

/** The record that closes the archive and locates the central directory. */
function endRecord(count: number, size: number, offset: number): Buffer {
  const record = Buffer.alloc(22);
  record.writeUInt32LE(0x0605_4b50, 0);
  record.writeUInt16LE(count, 8);
  record.writeUInt16LE(count, 10);
  record.writeUInt32LE(size, 12);
  record.writeUInt32LE(offset, 16);
  return record;
}

/**
 * The exact length of the archive of the given entries, in bytes.
 *
 * Every entry is stored, so its bytes take their own size, after a local
 * header of 30 bytes and its name, and the central directory holds a record
 * of 46 bytes and the name of each, before the end record of 22. An export
 * states this length before its first byte (record 0170).
 */
export function archiveLength(
  entries: Iterable<{ readonly path: string; readonly size: number }>,
): number {
  let length = 22;
  for (const entry of entries) {
    const name = Buffer.byteLength(entry.path, 'utf8');
    length += 30 + name + entry.size + 46 + name;
  }
  return length;
}

/** Produces the archive bytes, one entry at a time. */
async function* archiveChunks(
  entries: AsyncIterable<ZipEntry>,
  beforeEnd?: () => Promise<void>,
): AsyncGenerator<Buffer> {
  const directory: Buffer[] = [];
  let offset = 0;
  for await (const entry of entries) {
    const name = Buffer.from(entry.path, 'utf8');
    const size = 'bytes' in entry ? entry.bytes.length : entry.size;
    const checksum = 'bytes' in entry ? crc32(entry.bytes) : entry.checksum;
    const stamp = dosStamp(entry.modified);
    const header = localHeader(name, checksum, size, stamp);
    if (directory.length === maxArchiveEntries)
      throw tooLarge(
        `One zip archive holds ${String(maxArchiveEntries)} files at the most.`,
      );
    if (offset + header.length + size > maxArchiveBytes)
      throw tooLarge(megabytes());
    yield header;
    if ('bytes' in entry) yield entry.bytes;
    else yield* entry.chunks;
    directory.push(centralHeader(name, checksum, size, offset, stamp));
    offset += header.length + size;
  }
  const central = Buffer.concat(directory);
  if (offset + central.length + 22 > maxArchiveBytes)
    throw tooLarge(megabytes());
  yield central;
  await beforeEnd?.();
  yield endRecord(directory.length, central.length, offset);
}

/** One readable ZIP archive of the given entries. */
export function zipArchive(
  entries: AsyncIterable<ZipEntry>,
  beforeEnd?: () => Promise<void>,
): Readable {
  return Readable.from(archiveChunks(entries, beforeEnd));
}
