/** Fixed cause and action text for an image upload. No engine text reaches it. */
import {
  hasProblemSentence,
  problemCode,
  problemLimit,
  problemSentence,
  problemStatus,
} from './problem-text.ts';

const invalidImage =
  'The image is not valid. Export it as PNG, JPEG, GIF or WebP, then try again.';

const imageCauses: ReadonlyMap<string, string> = new Map([
  [
    'unsupported_media_type',
    'The image format is not supported. Use PNG, JPEG, GIF or WebP.',
  ],
  ['invalid_content', invalidImage],
  ['payload_too_large', 'The image cannot be added. Use a smaller image.'],
  ['storage_unavailable', 'The server is busy. Try again.'],
  ['forbidden', 'You cannot add images to this workspace now.'],
]);

/** A generated failure contributes only its parsed code, status and limit. */
export function imageUploadFailure(error: unknown): string {
  const code = problemCode(error);
  const status = problemStatus(error);
  if (code !== null) {
    const imageCause = imageCauses.get(code);
    if (imageCause !== undefined) return imageCause;
  }
  // The queue adds whether the device has the file.
  const isKnown = code !== null && hasProblemSentence(code);
  if (!isKnown && (status === null || status === 0))
    return 'The server could not be reached. Check the connection and try again.';
  const limit = problemLimit(error);
  const sentence = problemSentence(code, status, limit);
  return typeof sentence === 'string'
    ? sentence
    : problemSentence(null, status, limit);
}

const finalCodes: ReadonlySet<string> = new Set([
  'unsupported_media_type',
  'invalid_content',
  'payload_too_large',
  'forbidden',
]);

/** Whether a second try of the same file gives the same answer. */
export function isImageRefusal(error: unknown): boolean {
  return finalCodes.has(problemCode(error) ?? '');
}

/** The chosen file has no content. */
export function imageUploadInvalid(): string {
  return invalidImage;
}

/** The chosen file exceeds the byte cap on this device. */
export function imageUploadTooLarge(): string {
  return 'The image is too large. Use a smaller image.';
}

/** The request or the later insertion stops without a parsed cause. */
export function imageUploadInterruption(): string {
  return 'The image cannot be added. Try again.';
}
