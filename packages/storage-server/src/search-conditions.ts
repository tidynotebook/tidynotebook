/** The filters of a query, in the form that a search of the database reads. */
import type pg from 'pg';
import {
  foldText,
  inFolder,
  queryParts,
  queryTerms,
  type NoteFilter,
} from '@tidynotebook/core';
import { tagKey } from '@tidynotebook/markdown';
import { holdsLists } from './note-terms.ts';

/** The filters of a query, as the database reads them. */
export type Conditions = {
  readonly folders: readonly string[] | null;
  readonly from: Date | null;
  readonly to: Date | null;
  readonly holds: readonly string[] | null;
  readonly tags: readonly string[] | null;
  readonly otherTags: readonly string[] | null;
  /** Single words that a note must not hold. */
  readonly without: readonly string[];
  /** Words with a space or a sign, which need the text of the note. */
  readonly withoutText: readonly string[];
};

export const noConditions: Conditions = {
  folders: null,
  from: null,
  to: null,
  holds: null,
  tags: null,
  otherTags: null,
  without: [],
  withoutText: [],
};

const listOrNull = <T>(values: readonly T[]): readonly T[] | null =>
  values.length === 0 ? null : values;

const only = <Kind extends NoteFilter['kind']>(
  filters: readonly NoteFilter[],
  kind: Kind,
) =>
  filters.filter(
    (filter): filter is Extract<NoteFilter, { kind: Kind }> =>
      filter.kind === kind,
  );

/** The sets of facts of a note that pass `has:` and `is:`. */
function holdsThat(filters: readonly NoteFilter[]): readonly string[] | null {
  const contents = only(filters, 'has');
  const states = only(filters, 'is');
  if (contents.length + states.length === 0) return null;
  return holdsLists
    .filter((list) => {
      const holds = new Set<string>(list);
      const open = holds.has('open-task');
      const done = holds.has('done-task');
      return (
        contents.every(
          ({ content, not }) =>
            (content === 'task' ? open || done : holds.has(content)) !== not,
        ) &&
        states.every(
          ({ state, not }) => (state === 'todo' ? open : done && !open) !== not,
        )
      );
    })
    .map((list) => list.join(' '));
}

export async function conditionsOf(
  client: pg.PoolClient,
  workspaceId: string,
  filters: readonly NoteFilter[],
): Promise<Conditions> {
  let from = -Infinity;
  let to = Infinity;
  // Each filter is open at one end, so its opposite is the other side of it.
  for (const filter of only(filters, 'changed')) {
    const before = filter.from === -Infinity;
    const at = before ? filter.to : filter.from;
    if (before === filter.not) from = Math.max(from, at);
    else to = Math.min(to, at);
  }
  const inFilters = only(filters, 'in');
  let folders: readonly string[] | null = null;
  if (inFilters.length > 0) {
    const { rows } = await client.query(
      'select folder from public.notesapp_note_folders($1) as folder /* not null: folder */',
      [workspaceId],
    );
    folders = rows
      .map(({ folder }) => folder)
      .filter((path) => {
        const folded = foldText(path);
        return inFilters.every(
          ({ folder, not }) => inFolder(folded, folder) !== not,
        );
      });
  }
  const tags = only(filters, 'tag');
  const texts = only(filters, 'text').map(({ text }) => text);
  const single = (text: string): boolean =>
    queryTerms(queryParts(text)).size === 1 && /^[\p{L}\p{N}]+$/u.test(text);
  const named = (not: boolean): readonly string[] | null =>
    listOrNull(
      tags.filter((tag) => tag.not === not).map(({ name }) => tagKey(name)),
    );
  return {
    folders,
    from: Number.isFinite(from) ? new Date(from) : null,
    to: Number.isFinite(to) ? new Date(to) : null,
    holds: holdsThat(filters),
    tags: named(false),
    otherTags: named(true),
    without: texts.filter(single),
    withoutText: texts.filter((text) => !single(text)),
  };
}
