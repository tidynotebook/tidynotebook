/**
 * The searchable text of one note.
 *
 * The body of a row of `search_index` is the readable text of the note, and
 * `text_rule` names the version of the rule that made it. Every writer of a
 * row reads this module, so a row always states the rule it follows.
 */
import { noteTitle } from '@tidynotebook/core';
import {
  searchableLinkedNote,
  type NoteLink,
  type Tag,
} from '@tidynotebook/markdown';
import { indexedTags } from './note-tags.ts';
import { holdsOf, noteTerms, type NoteTerms } from './note-terms.ts';

export { noteTitle };

/**
 * The version of the rule by which the server reads a note for its row.
 *
 * Raise it when `readableText` of `@tidynotebook/markdown` changes what it
 * keeps, or when each note needs another read. `src/note-refresh.ts` then reads
 * every note with a row of an earlier rule again, while the server serves.
 */
export const searchTextRule = 6;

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

/**
 * The note links, the tags, the searchable text and the words of one note, from
 * one parse.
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
  readonly terms: NoteTerms;
} {
  // The excerpt is shown under the name of the note, so a first block that
  // repeats the name is no part of the text.
  const indexed = searchableLinkedNote(text, path, {
    title: noteTitle(path),
  });
  return {
    links: indexed.links,
    tags: indexedTags(indexed.tags),
    body: indexed.text,
    terms: noteTerms(
      path,
      indexed.text,
      indexed.headings,
      holdsOf(indexed.contents, indexed.tags),
    ),
  };
}
