/** The bytes of a picture for a reader who is not a member of the workspace. */
import { pipeline, Transform, type Readable } from 'node:stream';
import { createPictureCleaner } from '@tidynotebook/core';

export type PictureFault = 'unknown' | 'broken';

/**
 * Cleans a picture while it streams. The clean picture has the same size, so
 * the length that the store states is right for the answer.
 */
export function cleanedPicture(
  source: Readable,
  recordFault: (fault: PictureFault) => void,
): Readable {
  const cleaner = createPictureCleaner();
  const clean = new Transform({
    transform(chunk: Uint8Array, _encoding, done) {
      done(null, cleaner.push(chunk));
    },
    flush(done) {
      const rest = cleaner.end();
      const fault = cleaner.fault();
      if (fault !== null) recordFault(fault);
      done(null, rest);
    },
  });
  // Each side ends the other one, so a lost reader also ends the read.
  pipeline(source, clean, () => undefined);
  return clean;
}
