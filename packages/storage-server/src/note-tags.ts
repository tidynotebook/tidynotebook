/** The rows that the tags of one note give to `note_tags`. */
import { tagKey, tagLevels, type Tag } from '@tidynotebook/markdown';

/**
 * The most tags that the index keeps for one note, with the levels above them.
 * One long tag can have fifty levels, so a large note could write many times
 * its own size. The text of the note keeps every tag.
 */
export const mostTagsPerNote = 1000;

/** Each tag and each level above it one time, as the note first writes it. */
export function indexedTags(tags: readonly Tag[]): readonly Tag[] {
  const found = new Map<string, Tag>();
  for (const tag of tags)
    for (const name of tagLevels(tag.name)) {
      if (found.size >= mostTagsPerNote) return [...found.values()];
      const key = tagKey(name);
      if (!found.has(key)) found.set(key, { name, key });
    }
  return [...found.values()];
}
