/** The row that the tags of one note give to `note_tags`. */
import { tagKey, tagLevels, type Tag } from '@tidynotebook/markdown';

/**
 * The most tags that the index keeps for one note, with the levels above them.
 * One long tag can have fifty levels, so a large note could write many times
 * its own size. The text of the note keeps every tag.
 */
export const mostTagsPerNote = 200;

/** The tags of one note, in the form that both writes of `note_tags` read. */
export type TagRow = {
  readonly file_id: string;
  readonly revision_id: string;
  readonly keys: readonly string[];
  readonly names: readonly string[];
};

export function tagRow(
  fileId: string,
  revisionId: string,
  tags: readonly Tag[],
): TagRow {
  return {
    file_id: fileId,
    revision_id: revisionId,
    keys: tags.map(({ key }) => key),
    names: tags.map(({ name }) => name),
  };
}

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
