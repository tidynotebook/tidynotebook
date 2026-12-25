import { parseCalendarDate } from '../dates/calendar.ts';

export function isOccurrenceId(value: string): boolean {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function followingOccurrenceId(previous: string, date: string): string {
  if (!isOccurrenceId(previous) || !parseCalendarDate(date))
    throw new RangeError('Invalid occurrence identity or date.');
  return namedId(previous, date);
}

/** The identity of a task in the workspace that imports it. It never changes. */
export function importedTaskId(workspaceId: string, taskId: string): string {
  if (!isOccurrenceId(workspaceId) || !isOccurrenceId(taskId))
    throw new RangeError('Invalid workspace or task identity.');
  return namedId(workspaceId, taskId.toLowerCase());
}

/**
 * The UUID v5 of a name of at most 39 ASCII letters. With its namespace and the
 * SHA-1 padding it fits in one block, so a browser needs no Web Crypto.
 */
function namedId(namespace: string, name: string): string {
  const block = new DataView(new ArrayBuffer(64));
  const hex = namespace.replaceAll('-', '');
  for (let i = 0; i < 16; i++)
    block.setUint8(i, parseInt(hex.slice(2 * i, 2 * i + 2), 16));
  for (let i = 0; i < name.length; i++)
    block.setUint8(16 + i, name.charCodeAt(i));
  block.setUint8(16 + name.length, 0x80);
  block.setUint32(60, (16 + name.length) * 8);
  const digest = sha1Block(block);
  digest[6] = ((digest[6] ?? 0) & 15) | 0x50;
  digest[8] = ((digest[8] ?? 0) & 63) | 0x80;
  const value = Array.from(digest.subarray(0, 16), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  return [
    value.slice(0, 8),
    value.slice(8, 12),
    value.slice(12, 16),
    value.slice(16, 20),
    value.slice(20),
  ].join('-');
}

function rotateLeft(value: number, shift: number): number {
  return (value << shift) | (value >>> (32 - shift));
}

function sha1Block(block: DataView): Uint8Array {
  const words = Array.from({ length: 16 }, (_, i) => block.getUint32(i * 4));
  for (let i = 16; i < 80; i++) {
    words.push(
      rotateLeft(
        (words[i - 3] ?? 0) ^
          (words[i - 8] ?? 0) ^
          (words[i - 14] ?? 0) ^
          (words[i - 16] ?? 0),
        1,
      ),
    );
  }
  const initial = [
    0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0,
  ] as const;
  let a: number = initial[0],
    b: number = initial[1],
    c: number = initial[2],
    d: number = initial[3],
    e: number = initial[4];
  for (const [i, word] of words.entries()) {
    const mix =
      i < 20
        ? (b & c) | (~b & d)
        : i >= 40 && i < 60
          ? (b & c) | (b & d) | (c & d)
          : b ^ c ^ d;
    const constant =
      i < 20
        ? 0x5a827999
        : i < 40
          ? 0x6ed9eba1
          : i < 60
            ? 0x8f1bbcdc
            : 0xca62c1d6;
    const next = (rotateLeft(a, 5) + mix + e + constant + word) >>> 0;
    e = d;
    d = c;
    c = rotateLeft(b, 30);
    b = a;
    a = next;
  }
  const digest = new DataView(new ArrayBuffer(20));
  [a, b, c, d, e].forEach((value, i) =>
    digest.setUint32(i * 4, value + (initial[i] ?? 0)),
  );
  return new Uint8Array(digest.buffer);
}
