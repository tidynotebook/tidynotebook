/**
 * The searchable text of one note.
 *
 * The body of a row of `search_index` is the readable text of the note, and
 * `text_rule` names the version of the rule that made it. Every writer of a
 * row reads this module, so a row always states the rule it follows.
 */
import type { StoredRevisionInput } from '@tidynotebook/core';
import { indexNote, type NoteLink, type Tag } from '@tidynotebook/markdown';
import { indexedTags } from './note-tags.ts';

/**
 * The version of the rule by which the server reads a note for its row.
 *
 * Raise it when `readableText` of `@tidynotebook/markdown` changes what it
 * keeps, or when each note needs another read. `src/note-refresh.ts` then reads
 * every note with a row of an earlier rule again, while the server serves.
 */
export const searchTextRule = 5;

/**
 * The rule whose rows hold the same body as the rows of the present rule. Only
 * the check for links of version 0.1.0 can be missing.
 */
export const sameBodyRule = 4;

/** The rule of the row of a note that a server must read again. */
export const unfinishedRule = searchTextRule - 1;

/**
 * The marks of a link of version 0.1.0 in the source of a note, which is
 * `/notes/<id>` or `/attachments/<id>`. A character of the address can also be
 * a character reference or an escape, so those count too.
 */
const oldLinkMark = /\/(?:notes|attachments)\/|&#|&sol;|\\\//;

/** Whether a note can hold a link of version 0.1.0. A `false` is certain. */
export function mayHoldOldLink(text: string): boolean {
  return oldLinkMark.test(text);
}

/** The rule of the row of a note after a save, which changes no old link. */
export function ruleOfSave({
  content,
}: Pick<StoredRevisionInput, 'content'>): number {
  return content.kind === 'markdown' && mayHoldOldLink(content.text)
    ? unfinishedRule
    : searchTextRule;
}

/** The name of a note as a person sees it: its last segment, no `.md`. */
export function noteTitle(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.endsWith('.md') ? name.slice(0, -'.md'.length) : name;
}

/**
 * The note links, the tags and the searchable text of one note, from one parse.
 *
 * It throws `MarkdownLimitError` for a note over the limits of the grammar,
 * so a note that the renderer refuses writes no row.
 */
export function searchableNote(
  text: string,
  path: string,
): {
  readonly links: readonly NoteLink[];
  readonly tags: readonly Tag[];
  readonly body: string;
} {
  // The excerpt is shown under the name of the note, so a first block that
  // repeats the name is no part of the text.
  const indexed = indexNote(text, path, { title: noteTitle(path) });
  return {
    links: indexed.links,
    tags: indexedTags(indexed.tags),
    body: indexed.text,
  };
}
