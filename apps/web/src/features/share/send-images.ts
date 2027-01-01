/** Sends the images of a shared item, and names the ones that stay out. */
import type { ImageProblem, UploadedImage } from '../editor/upload-image.ts';

/** What the page says while the images of an item go up. */
function sendingLine(position: number, all: number): string {
  if (all === 1) return 'Saving the image.';
  return `Saving image ${String(position)} of ${String(all)}.`;
}

const unreachable: ImageProblem = {
  problem:
    'The images did not reach the server. Check the connection and try again.',
  canRetry: true,
};

/**
 * Sends the images that `sent` lacks and adds them to it, so a new try sends
 * only the rest. An image that can never go up does not stop the others.
 */
export async function sendImages(
  images: readonly File[],
  sent: Map<File, UploadedImage>,
  upload: (file: File) => Promise<UploadedImage | ImageProblem>,
  say: (line: string) => void,
): Promise<{
  /** Why the sending stopped, or `null` after the last image. */
  readonly lost: string | null;
  /** The reason of each image that a new try cannot send. */
  readonly refusedNow: ReadonlyMap<File, string>;
}> {
  const refusedNow = new Map<File, string>();
  for (const [index, file] of images.entries()) {
    if (sent.has(file)) continue;
    say(sendingLine(index + 1, images.length));
    const answer = await upload(file).catch(() => unreachable);
    if (!('problem' in answer)) sent.set(file, answer);
    else if (answer.canRetry) return { lost: answer.problem, refusedNow };
    else refusedNow.set(file, answer.problem);
  }
  return { lost: null, refusedNow };
}

/** Names the images that stay out, once for each reason. */
export function refusedImagesLine(
  refused: ReadonlyMap<File, string>,
  hasRest: boolean,
): string {
  const lines = [...new Set(refused.values())].map((reason) => {
    const names = [...refused]
      .filter(([, problem]) => problem === reason)
      .map(([file]) => file.name);
    return `Not saved: ${names.join(', ')}. ${reason}`;
  });
  return [
    ...lines,
    ...(hasRest ? ['The rest waits here. Save it or discard it.'] : []),
  ].join(' ');
}
