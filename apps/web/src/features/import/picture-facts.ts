/**
 * What the first bytes of a picture say: its type and its pixels.
 *
 * The server refuses a whole import for one picture whose type is not the one
 * of its name, or that is too large to draw. These facts let the import correct
 * the name, or leave out the one picture and name it.
 */
import type { AttachmentMediaType } from '@tidynotebook/core';

/** The most pixels of one picture, all of its frames together. */
export const maxPicturePixels = 40_000_000;

export type PictureFacts = {
  readonly type: AttachmentMediaType;
  /** The pixels of all frames together. */
  readonly pixels: number;
};

function text(view: DataView, at: number, length: number): string {
  if (at + length > view.byteLength) return '';
  return String.fromCharCode(
    ...new Uint8Array(view.buffer, view.byteOffset + at, length),
  );
}

function jpegPixels(view: DataView): number {
  let at = 2;
  while (view.getUint8(at) === 0xff) {
    const marker = view.getUint8(at + 1);
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    // A start of frame holds the size. C4, C8 and CC are other tables.
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    )
      return view.getUint16(at + 5) * view.getUint16(at + 7);
    at += 2 + view.getUint16(at + 2);
  }
  return 0;
}

function gifPixels(view: DataView): number {
  const tableBytes = (flags: number) => (flags & 0x80 ? 6 << (flags & 7) : 0);
  const afterBlocks = (from: number): number => {
    let at = from;
    while (view.getUint8(at) !== 0) at += 1 + view.getUint8(at);
    return at + 1;
  };
  let at = 13 + tableBytes(view.getUint8(10));
  let frames = 0;
  while (at < view.byteLength && view.getUint8(at) !== 0x3b) {
    if (view.getUint8(at) === 0x21) at = afterBlocks(at + 2);
    else if (view.getUint8(at) === 0x2c) {
      frames += 1;
      at = afterBlocks(at + 11 + tableBytes(view.getUint8(at + 9)));
    } else break;
  }
  return view.getUint16(6, true) * view.getUint16(8, true) * frames;
}

function webpPixels(view: DataView): number {
  const uint24 = (at: number) =>
    view.getUint16(at, true) + (view.getUint8(at + 2) << 16);
  const kind = text(view, 12, 4);
  if (kind === 'VP8 ')
    return (
      (view.getUint16(26, true) & 0x3fff) * (view.getUint16(28, true) & 0x3fff)
    );
  if (kind === 'VP8L') {
    const bits = view.getUint32(21, true);
    return ((bits & 0x3fff) + 1) * (((bits >>> 14) & 0x3fff) + 1);
  }
  if (kind !== 'VP8X') return 0;
  let frames = 0;
  for (
    let at = 12;
    at + 8 <= view.byteLength;
    at += 8 + ((view.getUint32(at + 4, true) + 1) & ~1)
  )
    if (text(view, at, 4) === 'ANMF') frames += 1;
  return (uint24(24) + 1) * (uint24(27) + 1) * Math.max(1, frames);
}

/** The facts of a picture, or `null` for bytes that are no picture. */
export function pictureFacts(bytes: Uint8Array): PictureFacts | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    let type: AttachmentMediaType;
    let pixels: number;
    if (text(view, 0, 8) === '\x89PNG\r\n\x1a\n') {
      type = 'image/png';
      pixels = view.getUint32(16) * view.getUint32(20);
    } else if (view.getUint16(0) === 0xffd8) {
      type = 'image/jpeg';
      pixels = jpegPixels(view);
    } else if (/^GIF8[79]a$/.test(text(view, 0, 6))) {
      type = 'image/gif';
      pixels = gifPixels(view);
    } else if (text(view, 0, 4) === 'RIFF' && text(view, 8, 4) === 'WEBP') {
      type = 'image/webp';
      pixels = webpPixels(view);
    } else return null;
    return pixels > 0 ? { type, pixels } : null;
  } catch {
    // A read past the end: the file is not complete.
    return null;
  }
}
