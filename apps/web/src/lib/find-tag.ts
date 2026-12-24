import { tagKey } from '@tidynotebook/markdown';
import type { TagNotes } from '@tidynotebook/sync';

/**
 * The tag that the address names. A list can hold a name that a person cannot
 * type as a tag, such as the level above `#2024/q1` or a name in the front
 * matter, so this compares keys and does not read the text as a typed tag.
 */
export function findTag(
  tags: readonly TagNotes[],
  text: string,
): TagNotes | undefined {
  const key = tagKey(text);
  return tags.find((tag) => tag.key === key);
}
