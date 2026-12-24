import type { RelatedNote } from '@tidynotebook/sync';
import { baseNameOf, displayNoteName } from './note-name.ts';

/** Why a note is in the list of related notes, such as `#garden, tomatoes`. */
export function relatedReason({ tags, words, links }: RelatedNote): string {
  const shared = [...tags.map((tag) => `#${tag}`), ...words].slice(0, 4);
  const names = links.map((path) => displayNoteName(baseNameOf(path)));
  return [
    ...(names.length === 0 ? [] : [`Also links to ${names.join(', ')}`]),
    ...(shared.length === 0 ? [] : [`Shares ${shared.join(', ')}`]),
  ].join('. ');
}

/** What the list says when it can lack a note, or nothing. */
export function relatedNotice({
  rows,
  missing,
}: {
  readonly rows: number;
  /** How many notes of the workspace this device does not hold. */
  readonly missing: number;
}): string {
  if (missing > 0)
    return rows === 0
      ? 'No related notes on this device. Some notes are not on it yet.'
      : 'Some notes are not on this device yet.';
  return rows === 0 ? 'No related notes.' : '';
}
