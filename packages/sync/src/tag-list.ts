/**
 * The tags of many notes, and the notes of each tag.
 *
 * A note with `#area/topic` also belongs to `area`, so each level of a tag is
 * a tag of the list. Each level shows in the spelling that most notes use, so
 * a tag and the tags below it always start with the same words.
 */
import { tagKey, tagLevels, type Tag } from '@tidynotebook/markdown';

/** One tag with the notes that have it or a tag below it. */
export type TagNotes = Tag & { readonly fileIds: readonly string[] };

type Found = {
  readonly fileIds: Set<string>;
  readonly spellings: Map<string, number>;
};

const levels = new Intl.Collator('en', { numeric: true });

/** Orders tags level by level, so a tag comes right before the tags below it. */
function byLevel(left: Tag, right: Tag): number {
  const one = left.key.split('/');
  const other = right.key.split('/');
  for (const [index, level] of one.entries()) {
    const against = other[index];
    if (against === undefined) return 1;
    const order =
      levels.compare(level, against) ||
      (level === against ? 0 : level < against ? -1 : 1);
    if (order !== 0) return order;
  }
  return one.length - other.length;
}

/** The spelling that most notes use, and the first by code for a tie. */
function usualSpelling(spellings: ReadonlyMap<string, number>): string {
  let usual = '';
  let most = 0;
  for (const [name, count] of spellings)
    if (count > most || (count === most && name < usual)) {
      usual = name;
      most = count;
    }
  return usual;
}

export function tagList(
  notes: Iterable<{
    readonly fileId: string;
    readonly tags: readonly Tag[];
  }>,
): readonly TagNotes[] {
  const found = new Map<string, Found>();
  for (const { fileId, tags } of notes) {
    // The server counts the first spelling of a note too, see `notesapp_tags`.
    const counted = new Set<string>();
    for (const tag of tags)
      for (const name of tagLevels(tag.name)) {
        const key = tagKey(name);
        if (counted.has(key)) continue;
        counted.add(key);
        let entry = found.get(key);
        if (entry === undefined) {
          entry = { fileIds: new Set(), spellings: new Map() };
          found.set(key, entry);
        }
        entry.fileIds.add(fileId);
        const level = name.slice(name.lastIndexOf('/') + 1);
        entry.spellings.set(level, (entry.spellings.get(level) ?? 0) + 1);
      }
  }
  const usual = new Map(
    [...found].map(([key, { spellings }]) => [key, usualSpelling(spellings)]),
  );
  return [...found]
    .map(([key, { fileIds }]) => ({
      key,
      name: tagLevels(key)
        .map((above) => usual.get(above))
        .join('/'),
      fileIds: [...fileIds],
    }))
    .sort(byLevel);
}
