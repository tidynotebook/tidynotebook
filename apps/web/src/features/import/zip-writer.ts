/** Writes the ZIP archive that the import sends to the server. */
import { maxExpansionRatio } from '@tidynotebook/core';
import { crc32 } from './crc32.ts';

/** The content of one file, packed as a ZIP archive holds it. */
export type PackedFile = {
  readonly path: string;
  readonly size: number;
  readonly crc: number;
  readonly method: number;
  readonly packed: Blob;
};

const minimumDeflateBytes = 512;

/**
 * Whether the server takes these packed bytes. It refuses an archive that
 * expands too far, so a text that repeats itself goes up as it is.
 */
export function packedWell(size: number, packed: Blob): boolean {
  return packed.size <= size && size <= maxExpansionRatio * packed.size;
}

/**
 * Packs new content. Text gets smaller, so a small connection sends less.
 *
 * `stored` has the same bytes. A file of the disk is one, so the browser does
 * not hold a copy of each image until the end of the import.
 */
export async function packBytes(
  path: string,
  bytes: Uint8Array<ArrayBuffer>,
  compress: boolean,
  stored: Blob = new Blob([bytes]),
): Promise<PackedFile> {
  const facts = { path, size: bytes.length, crc: crc32(bytes) };
  if (!compress || bytes.length < minimumDeflateBytes)
    return { ...facts, method: 0, packed: stored };
  const packed = await new Response(
    stored.stream().pipeThrough(new CompressionStream('deflate-raw')),
  ).blob();
  return packedWell(bytes.length, packed)
    ? { ...facts, method: 8, packed }
    : { ...facts, method: 0, packed: stored };
}

const nameIsUtf8 = 0x0800;

function record(
  signature: number,
  fields: readonly (readonly [bytes: 2 | 4, value: number])[],
): Uint8Array<ArrayBuffer> {
  const length = fields.reduce((sum, [bytes]) => sum + bytes, 4);
  const view = new DataView(new ArrayBuffer(length));
  view.setUint32(0, signature, true);
  let at = 4;
  for (const [bytes, value] of fields) {
    if (bytes === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += bytes;
  }
  return new Uint8Array(view.buffer);
}

/**
 * One archive of packed files. The bytes of a file that came from another
 * archive are a slice of it, so the browser never holds them in memory.
 */
export function writeZip(files: readonly PackedFile[]): Blob {
  const parts: BlobPart[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  const encoder = new TextEncoder();
  let offset = 0;
  for (const { path, size, crc, method, packed } of files) {
    const name = encoder.encode(path);
    const facts = [
      [2, nameIsUtf8],
      [2, method],
      // The archive states no time, because the workspace sets its own.
      [2, 0],
      [2, 0x21],
      [4, crc],
      [4, packed.size],
      [4, size],
      [2, name.length],
      [2, 0],
    ] as const;
    const local = record(0x04034b50, [[2, 20], ...facts]);
    parts.push(local, name, packed);
    directory.push(
      record(0x02014b50, [
        [2, 20],
        [2, 20],
        ...facts,
        [2, 0],
        [2, 0],
        [2, 0],
        [4, 0],
        [4, offset],
      ]),
      name,
    );
    offset += local.length + name.length + packed.size;
  }
  const length = directory.reduce((sum, part) => sum + part.length, 0);
  return new Blob(
    [
      ...parts,
      ...directory,
      record(0x06054b50, [
        [2, 0],
        [2, 0],
        [2, files.length],
        [2, files.length],
        [4, length],
        [4, offset],
        [2, 0],
      ]),
    ],
    { type: 'application/zip' },
  );
}
