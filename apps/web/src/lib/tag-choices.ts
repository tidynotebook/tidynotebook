/** The tags that the editor offers while a person types one. */
import type { TagChoice } from '@tidynotebook/editor';

/** How long a list of tags serves before the next use reads it again. */
export const tagChoicesMs = 5000;

export type TagAnswer = {
  readonly choices: readonly TagChoice[];
  /** False while the device still reads some of its notes. */
  readonly complete: boolean;
};

/**
 * Keeps the last complete list of tags, so a key press does not wait for a
 * read. A list that lacks notes serves one time. After a failed read the last
 * list serves again, or nothing.
 */
export function createTagChoices(
  read: () => Promise<TagAnswer>,
  now: () => number = Date.now,
): () => Promise<readonly TagChoice[]> {
  let last: TagAnswer = { choices: [], complete: false };
  let readAt = -Infinity;
  let reading: Promise<readonly TagChoice[]> | null = null;

  async function readAgain(): Promise<readonly TagChoice[]> {
    try {
      const answer = await read();
      if (answer.complete) readAt = now();
      // A complete list is better than a newer one that lacks notes.
      if (answer.complete || !last.complete) last = answer;
    } catch {
      // The next use reads again.
    }
    reading = null;
    return last.choices;
  }

  return () => {
    if (now() - readAt >= tagChoicesMs) reading ??= readAgain();
    return last.complete || reading === null
      ? Promise.resolve(last.choices)
      : reading;
  };
}
