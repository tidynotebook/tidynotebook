/**
 * The tags of many notes, and the notes of each tag.
 *
 * A note with `#area/topic` also belongs to `area`, so each level of a tag is
 * a tag of the list. A tag shows in the spelling that most notes use.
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
  for (const { fileId, tags } of notes)
    for (const tag of tags)
      for (const name of tagLevels(tag.name)) {
        const key = tagKey(name);
        let entry = found.get(key);
        if (entry === undefined) {
          entry = { fileIds: new Set(), spellings: new Map() };
          found.set(key, entry);
        }
        entry.fileIds.add(fileId);
        entry.spellings.set(name, (entry.spellings.get(name) ?? 0) + 1);
      }
  return [...found]
    .map(([key, { fileIds, spellings }]) => ({
      key,
      name: usualSpelling(spellings),
      fileIds: [...fileIds],
    }))
    .sort(byLevel);
}
