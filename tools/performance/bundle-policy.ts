/** The first-screen JavaScript policy, shared by CI and production-build tests. */
import { gzipSync } from 'node:zlib';

/** The content hash that the build puts in the name of each emitted file. */
const fileNameHash = /-[A-Za-z0-9_-]{8}(?=\.(?:js|css|mjs|wasm|woff2?)\b)/g;

/**
 * The gzip size of one first-screen script, with the content hash in each
 * file name replaced by one constant. A change to a lazy chunk renames it,
 * and its new name compresses differently in each script that imports it, so
 * the same first-screen code moved by tens of bytes. With the constant, only
 * a change of code changes the size.
 */
export function firstScreenGzipBytes(bytes: Uint8Array): number {
  const text = Buffer.from(bytes)
    .toString('utf8')
    .replace(fileNameHash, '-00000000');
  return gzipSync(text, { level: 9 }).byteLength;
}

export const firstScreenCeilingBytes = Math.floor(0.62 * 1024 * 1024);
// The budget leaves about 7 KiB over the larger of the two start pages, so a
// small feature fits and a library that returns to the first screen does not.
// The note document engine is such a library: it loads after the first screen.
export const firstScreenBudgetBytes = Math.min(
  firstScreenCeilingBytes,
  270_336,
);

export function withinFirstScreenBudget(bytes: number): boolean {
  return (
    Number.isFinite(bytes) && bytes >= 0 && bytes <= firstScreenBudgetBytes
  );
}

/**
 * The most script files that the page of tasks loads at its start.
 *
 * Each small file is compressed alone, so 26 files cost 3 KB more than these.
 * The build puts a module of the application into the correct file by its
 * imports. A module of a package needs its name in `taskRowsPart` or
 * `framePart` of `apps/web/vite.config.ts`, or it makes one more file.
 */
export const tasksScreenFileLimit = 11;

/** Gzip bytes for the English parser loaded when the task editor opens. */
export const taskParserBudgetBytes = 3 * 1024;
