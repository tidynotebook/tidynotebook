/**
 * Removes from a picture what only its owner should know: the place, the date,
 * the names of the camera and of people, and the pictures inside the picture.
 *
 * Each part that a browser does not need to draw the picture becomes zeros. The
 * picture is not encoded again, so its look and its size stay. A list names the
 * parts that stay, so a new kind of data goes out too. The rotation stays, or
 * the picture would lie on its side.
 *
 * The bytes come from strangers. The cleaner reads them one time, from the
 * start to the end, and holds at most one part of 64 KB.
 */
import { crc32 } from './crc32.ts';

type Step = {
  /** `scan` keeps the bytes up to the next marker of a JPEG. */
  readonly kind: 'read' | 'keep' | 'blank' | 'scan' | 'blankScan';
  readonly bytes: number;
};

/** Gets the bytes of each `read`, and can change them until its next step. */
type Format = Generator<Step, 'broken' | 'complete', Uint8Array>;

/** The largest part of a JPEG, and the bound of each part that is read whole. */
const heldBytes = 0xffff;

const read = (bytes: number): Step => ({ kind: 'read', bytes });
const keep = (bytes: number): Step => ({ kind: 'keep', bytes });
const blank = (bytes: number): Step => ({ kind: 'blank', bytes });

const viewOf = (bytes: Uint8Array): DataView =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function hasText(bytes: Uint8Array, at: number, text: string): boolean {
  if (at + text.length > bytes.length) return false;
  for (let index = 0; index < text.length; index += 1)
    if (bytes[at + index] !== text.charCodeAt(index)) return false;
  return true;
}

function writeText(bytes: Uint8Array, at: number, text: string): void {
  for (let index = 0; index < text.length; index += 1)
    bytes[at + index] = text.charCodeAt(index);
}

const exifStart = 'Exif\0\0';
const rotationTag = 0x0112;
/** The type of a number of two bytes in a TIFF. */
const shortType = 3;
/**
 * The header of a TIFF and one entry. The end of the list is zeros after it,
 * and a browser reads the rotation also without it.
 */
const rotationBytes = 22;

/** The rotation that an EXIF part states, from 1 to 8. The value 1 is none. */
function rotationOf(tiff: Uint8Array): number {
  if (tiff.length < 8) return 1;
  const view = viewOf(tiff);
  const isLittle = hasText(tiff, 0, 'II');
  if (!isLittle && !hasText(tiff, 0, 'MM')) return 1;
  const start = view.getUint32(4, isLittle);
  if (start + 2 > tiff.length) return 1;
  const count = view.getUint16(start, isLittle);
  for (let index = 0; index < count; index += 1) {
    const entry = start + 2 + index * 12;
    if (entry + 12 > tiff.length) return 1;
    if (view.getUint16(entry, isLittle) !== rotationTag) continue;
    // A browser does not turn the picture for another type or count.
    if (view.getUint16(entry + 2, isLittle) !== shortType) continue;
    if (view.getUint32(entry + 4, isLittle) !== 1) continue;
    const value = view.getUint16(entry + 8, isLittle);
    return value >= 1 && value <= 8 ? value : 1;
  }
  return 1;
}

/** Leaves only the rotation in an EXIF part of the same length. */
function keepRotation(part: Uint8Array): void {
  const start = hasText(part, 0, exifStart) ? exifStart.length : 0;
  const tiff = part.subarray(start);
  const rotation = rotationOf(tiff);
  tiff.fill(0);
  if (tiff.length < rotationBytes) return;
  const view = viewOf(tiff);
  writeText(tiff, 0, 'MM');
  view.setUint16(2, 42);
  view.setUint32(4, 8);
  view.setUint16(8, 1);
  view.setUint16(10, rotationTag);
  view.setUint16(12, shortType);
  view.setUint32(14, 1);
  view.setUint16(18, rotation);
}

const isFrameMarker = (marker: number): boolean =>
  // Frames, tables, scans, restarts and their sizes.
  (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc8) ||
  (marker >= 0xda && marker <= 0xdf);

function* jpeg(): Format {
  yield keep(2);
  for (;;) {
    // Some programs leave bytes between two parts, and a browser skips them.
    yield { kind: 'blankScan', bytes: Infinity };
    const marker = (yield read(2))[1] ?? 0;
    if (marker === 0xd9) return 'complete';
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    const size = viewOf(yield read(2));
    const length = size.getUint16(0) - 2;
    if (marker === 0xd8 || (length < 0 && isFrameMarker(marker)))
      return 'broken';
    if (length < 0) {
      // A browser reads such a part as an empty one.
      size.setUint16(0, 2);
      continue;
    }
    if (isFrameMarker(marker)) {
      yield keep(length);
      if (marker === 0xda) yield { kind: 'scan', bytes: Infinity };
      continue;
    }
    const part = yield read(length);
    if (marker === 0xe1 && hasText(part, 0, exifStart)) keepRotation(part);
    // The size of a pixel stays. The small preview after it does not.
    else if (marker === 0xe0 && hasText(part, 0, 'JFIF\0')) part.fill(0, 12);
    else if (marker === 0xee && hasText(part, 0, 'Adobe')) part.fill(0, 12);
    else if (marker !== 0xe2 || !hasText(part, 0, 'ICC_PROFILE\0'))
      part.fill(0);
  }
}

const pngParts = new Set(
  'IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP cICP mDCV cLLI sBIT bKGD hIST pHYs acTL fcTL fdAT'.split(
    ' ',
  ),
);

/** A part that each PNG reader skips. */
const pngVoid = 'voId';

function* png(): Format {
  yield keep(8);
  for (;;) {
    const head = yield read(8);
    const length = viewOf(head).getUint32(0);
    const type = String.fromCharCode(...head.subarray(4));
    if (pngParts.has(type)) {
      yield keep(length + 4);
      if (type === 'IEND') return 'complete';
      continue;
    }
    const isRotation =
      type === 'eXIf' && length >= rotationBytes && length <= heldBytes;
    if (!isRotation) writeText(head, 4, pngVoid);
    let sum = crc32(head.subarray(4));
    for (let left = length; left > 0; left -= heldBytes) {
      const part = yield read(Math.min(left, heldBytes));
      if (isRotation) keepRotation(part);
      else part.fill(0);
      sum = crc32(part, sum);
    }
    viewOf(yield read(4)).setUint32(0, sum);
  }
}

const webpParts = new Set(['VP8 ', 'VP8L', 'ALPH', 'ICCP', 'ANIM']);

function* webp(): Format {
  // The size counts the bytes from the word `WEBP` on.
  let left = viewOf(yield read(12)).getUint32(4, true) - 4;
  while (left >= 8) {
    const head = yield read(8);
    const stated = viewOf(head).getUint32(4, true);
    const type = String.fromCharCode(...head.subarray(0, 4));
    left -= 8;
    const length = Math.min(stated + (stated % 2), left);
    if (type === 'ANMF') {
      // The parts of a frame of an animation follow its own 16 bytes.
      yield keep(Math.min(16, left));
      left -= 16;
      continue;
    }
    left -= length;
    if (webpParts.has(type)) yield keep(length);
    else if (type === 'VP8X' && length === 10) {
      const facts = yield read(length);
      // The bit that announces an XMP part.
      facts[0] = (facts[0] ?? 0) & ~0x04;
    } else if (type === 'EXIF' && length <= heldBytes)
      keepRotation(yield read(length));
    else {
      writeText(head, 0, 'VOID');
      yield blank(length);
    }
  }
  return 'complete';
}

const colorTable = (flags: number): number =>
  flags & 0x80 ? 3 * 2 ** ((flags & 0x07) + 1) : 0;

/** The repeat of an animation and the color profile. */
const gifParts = ['NETSCAPE2.0', 'ANIMEXTS1.0', 'ICCRGBG1012'];

function* gifBlocks(isKept: boolean): Generator<Step, void, Uint8Array> {
  for (;;) {
    const length = (yield read(1))[0] ?? 0;
    if (length === 0) return;
    yield isKept ? keep(length) : blank(length);
  }
}

function* gif(): Format {
  yield keep(6);
  yield keep(colorTable((yield read(7))[4] ?? 0));
  for (;;) {
    const kind = yield read(1);
    if (kind[0] === 0x3b) return 'complete';
    if (kind[0] === 0x2c) {
      yield keep(colorTable((yield read(9))[8] ?? 0) + 1);
      yield* gifBlocks(true);
    } else if (kind[0] === 0x21) {
      const label = (yield read(1))[0];
      if (label !== 0xff) {
        yield* gifBlocks(label === 0xf9);
        continue;
      }
      const length = (yield read(1))[0] ?? 0;
      if (length === 0) continue;
      const name = yield read(length);
      const isKept = gifParts.some((part) => hasText(name, 0, part));
      if (!isKept) name.fill(0);
      yield* gifBlocks(isKept);
    } else {
      kind.fill(0);
      return 'broken';
    }
  }
}

function formatOf(start: Uint8Array): Format | null {
  if (start[0] === 0xff && start[1] === 0xd8) return jpeg();
  if (hasText(start, 0, '\x89PNG\r\n\x1a\n')) return png();
  if (hasText(start, 0, 'RIFF') && hasText(start, 8, 'WEBP')) return webp();
  return hasText(start, 0, 'GIF8') ? gif() : null;
}

const signatureBytes = 12;

/**
 * A picture of 20 MB needs fewer than 200,000 steps. A file of very many empty
 * parts would keep the processor busy.
 */
const maxSteps = 400_000;

/** Where the next marker of a JPEG starts, or the last byte that can be one. */
function markerAt(bytes: Uint8Array, from: number): number {
  let at = from;
  for (; at < bytes.length; at += 1) {
    if (bytes[at] !== 0xff) continue;
    const next = bytes[at + 1];
    if (next === undefined) return at;
    if (next === 0xff || next === 0) {
      if (next === 0) at += 1;
      continue;
    }
    if (next >= 0xd0 && next <= 0xd7) {
      at += 1;
      continue;
    }
    return at;
  }
  return at;
}

export type PictureCleaner = {
  /** The clean bytes that are ready. All answers together have the same size. */
  readonly push: (chunk: Uint8Array) => Uint8Array<ArrayBuffer>;
  readonly end: () => Uint8Array<ArrayBuffer>;
  /**
   * `unknown` is no picture that the application takes, and `broken` has a part
   * that no browser reads. The bytes from there on are zeros.
   */
  readonly fault: () => 'unknown' | 'broken' | null;
};

export function createPictureCleaner(): PictureCleaner {
  let held = new Uint8Array(0);
  let format: Format | null = null;
  let step: Step = read(signatureBytes);
  let done = 0;
  let steps = 0;
  let fault: 'unknown' | 'broken' | null = null;

  const finish = (result: 'unknown' | 'broken' | 'complete'): void => {
    if (result !== 'complete') fault = result;
    step = blank(Infinity);
  };
  const advance = (bytes: Uint8Array): void => {
    done = 0;
    if (format === null) return;
    steps += 1;
    if (steps > maxSteps) {
      finish('broken');
      return;
    }
    const next = format.next(bytes);
    if (next.done === true) finish(next.value);
    else step = next.value;
  };
  const nothing = new Uint8Array(0);

  /** Cleans the bytes in their place, and answers how many are ready. */
  function clean(bytes: Uint8Array): number {
    let at = 0;
    if (format === null && fault === null) {
      if (bytes.length < signatureBytes) return 0;
      format = formatOf(bytes);
      if (format === null) finish('unknown');
      else advance(nothing);
    }
    for (;;) {
      const left = bytes.length - at;
      if (step.kind === 'read') {
        if (left < step.bytes) return at;
        const part = bytes.subarray(at, at + step.bytes);
        at += step.bytes;
        advance(part);
      } else if (step.kind === 'scan' || step.kind === 'blankScan') {
        const end = markerAt(bytes, at);
        if (step.kind === 'blankScan')
          for (let index = at; index < end; index += 1)
            if (bytes[index] !== 0xff) bytes[index] = 0;
        at = end;
        if (bytes.length - at < 2) return at;
        advance(nothing);
      } else {
        const count = Math.min(step.bytes - done, left);
        if (step.kind === 'blank') bytes.fill(0, at, at + count);
        at += count;
        done += count;
        if (done < step.bytes) return at;
        advance(nothing);
      }
    }
  }

  return {
    push(chunk) {
      const bytes = new Uint8Array(held.length + chunk.length);
      bytes.set(held);
      bytes.set(chunk, held.length);
      const ready = clean(bytes);
      held = bytes.slice(ready);
      return bytes.subarray(0, ready);
    },
    end() {
      // A picture that stops in the middle of a part shows nothing of it.
      const rest = new Uint8Array(held.length);
      held = new Uint8Array(0);
      if (format === null) finish('unknown');
      return rest;
    },
    fault: () => fault,
  };
}

/** Cleans a whole picture, or answers `null` when it is no known picture. */
export function cleanPicture(
  bytes: Uint8Array,
): Uint8Array<ArrayBuffer> | null {
  const cleaner = createPictureCleaner();
  const start = cleaner.push(bytes);
  const rest = cleaner.end();
  if (cleaner.fault() === 'unknown') return null;
  const clean = new Uint8Array(bytes.length);
  clean.set(start);
  clean.set(rest, start.length);
  return clean;
}
