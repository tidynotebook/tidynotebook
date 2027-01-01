import type { RelatedNote } from '@tidynotebook/sync';
import { baseNameOf, displayNoteName } from './note-name.ts';
import { noteCount } from './note-count.ts';

/** Why a note is in the list of related notes, such as `#garden, tomatoes`. */
export function relatedReason({ tags, words, links }: RelatedNote): string {
  const shared = [...tags.map((tag) => `#${tag}`), ...words].slice(0, 4);
  const names = links.map((path) => displayNoteName(baseNameOf(path)));
  return [
    ...(names.length === 0 ? [] : [`Also links to ${names.join(', ')}`]),
    ...(shared.length === 0 ? [] : [`Shares ${shared.join(', ')}`]),
  ].join('. ');
}

type RelatedRow = {
  readonly fileId: string;
  readonly path: string;
  readonly reason: string;
  /** True when another row has the same name. */
  readonly twin: boolean;
};

/** What the list shows of an answer, by the notes that the workspace has now. */
export function relatedView(
  answer: {
    readonly notes: readonly RelatedNote[];
    readonly complete: boolean;
    readonly holds: { readonly has: (fileId: string) => boolean };
  },
  notes: readonly { readonly fileId: string; readonly path: string }[],
): {
  readonly rows: readonly RelatedRow[];
  readonly text: string;
  /** True while a later answer can hold more. */
  readonly waits: boolean;
} {
  const paths = new Map(notes.map(({ fileId, path }) => [fileId, path]));
  const nameOf = (path: string): string => displayNoteName(baseNameOf(path));
  const found = answer.notes.flatMap((note) => {
    const path = paths.get(note.fileId);
    return path === undefined ? [] : [{ note, path }];
  });
  const names = found.map(({ path }) => nameOf(path));
  const rows = found.map(({ note, path }) => ({
    fileId: note.fileId,
    path,
    reason: relatedReason(note),
    twin: names.filter((name) => name === nameOf(path)).length > 1,
  }));
  const missing = notes.some(({ fileId }) => !answer.holds.has(fileId));
  return {
    rows,
    text: relatedText(rows.length, answer.complete, missing),
    waits: !answer.complete || missing,
  };
}

function relatedText(
  rows: number,
  complete: boolean,
  missing: boolean,
): string {
  if (!complete) return 'Reading your notes…';
  const found =
    rows === 0
      ? 'No related notes'
      : noteCount(rows).replace(/(?=notes?$)/, 'related ');
  return missing
    ? `${found} on this device. Some notes are not on it yet.`
    : found;
}
