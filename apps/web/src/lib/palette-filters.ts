/**
 * What the palette offers while a person types a filter, such as `in:Pro`.
 *
 * A choice writes its whole value into the field, so a person learns what the
 * filter looks like and can type it the next time.
 */
import {
  filterBeingTyped,
  filterValues,
  foldText,
  holdsQuote,
  readFilters,
  type FilterName,
  type NoteFilter,
} from '@tidynotebook/core';
import { tagKey } from '@tidynotebook/markdown';
import type { TagNotes } from '@tidynotebook/sync';
import type { PaletteNote, PalettePick } from './palette-items.ts';

/** One value that completes the filter at the end of the field. */
export type FilterChoice = {
  readonly name: FilterName;
  readonly label: string;
  readonly detail: string;
  /** The text of the field after the choice. */
  readonly query: string;
};

export type FilterChoices = {
  readonly choices: readonly FilterChoice[];
  /** True when the typed value is one of the values already. */
  readonly exact: boolean;
};

type Value = { readonly value: string; readonly detail: string };

const choiceLimit = 8;

const noteCount = (count: number): string =>
  count === 1 ? '1 note' : `${String(count)} notes`;

const folderLists = new WeakMap<readonly PaletteNote[], readonly Value[]>();

/** Each folder with its notes and the notes below it, the largest first. */
function foldersOf(notes: readonly PaletteNote[]): readonly Value[] {
  const known = folderLists.get(notes);
  if (known !== undefined) return known;
  const counts = new Map<string, number>();
  for (const { path } of notes)
    for (let at = path.indexOf('/'); at > 0; at = path.indexOf('/', at + 1)) {
      const folder = path.slice(0, at);
      counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
  // `in:Projects` also finds `Archive/Projects`, so a folder with such a twin
  // takes a slash before its name.
  const twins = new Set(
    [...counts.keys()].flatMap((folder) => {
      const names = foldText(folder).split('/');
      return names.slice(1).map((_, at) => names.slice(at + 1).join('/'));
    }),
  );
  const folders = [...counts]
    // A quote ends a value, so no filter can name such a folder.
    .filter(([folder]) => !holdsQuote(folder))
    .sort(([, left], [, right]) => right - left)
    .map(([folder, count]) => ({
      value: twins.has(foldText(folder)) ? `/${folder}` : folder,
      detail: noteCount(count),
    }));
  folderLists.set(notes, folders);
  return folders;
}

const contentDetails = {
  task: 'Notes with a checkbox',
  link: 'Notes with a link',
  image: 'Notes with an image',
  tag: 'Notes with a tag',
} as const;

const stateDetails = {
  todo: 'Notes with an open checkbox',
  done: 'Notes with all checkboxes checked',
} as const;

function daysOf(name: 'before' | 'after', now: number): readonly Value[] {
  const year = String(new Date(now).getFullYear());
  return name === 'after'
    ? [
        { value: 'today', detail: 'Changed today' },
        { value: 'yesterday', detail: 'Changed yesterday or today' },
        { value: '7d', detail: 'Changed in the last 7 days' },
        { value: '30d', detail: 'Changed in the last 30 days' },
        { value: year, detail: `Changed in ${year}` },
      ]
    : [
        { value: 'today', detail: 'Last changed before today' },
        { value: '7d', detail: 'Not changed for 7 days' },
        { value: '30d', detail: 'Not changed for 30 days' },
        { value: year, detail: `Last changed before ${year}` },
      ];
}

function valuesOf(
  name: FilterName,
  notes: readonly PaletteNote[],
  tags: readonly TagNotes[],
  now: number,
): readonly Value[] {
  if (name === 'in') return foldersOf(notes);
  if (name === 'tag')
    return tags
      .filter((tag) => !holdsQuote(tag.name))
      .map((tag) => ({ value: tag.name, count: tag.fileIds.length }))
      .sort((left, right) => right.count - left.count)
      .map(({ value, count }) => ({ value, detail: noteCount(count) }));
  if (name === 'has')
    return filterValues.has.map((value) => ({
      value,
      detail: contentDetails[value],
    }));
  if (name === 'is')
    return filterValues.is.map((value) => ({
      value,
      detail: stateDetails[value],
    }));
  return daysOf(name, now);
}

const dayHint = 'Type a day, a month or a year, such as 2026-05 or 7d.';
const hints: Readonly<Record<FilterName, string>> = {
  in: 'No folder matches.',
  tag: 'No tag matches.',
  has: 'Type has:task, has:link, has:image or has:tag.',
  is: 'Type is:todo or is:done.',
  before: dayHint,
  after: dayHint,
};

const withoutSlash = (folder: string): string => folder.replace(/^\/+/, '');

/** Whether the typed value is this value already, as the filter reads it. */
function isTyped(name: FilterName, value: string, typed: string): boolean {
  if (name === 'tag') return tagKey(value) === tagKey(typed);
  return name === 'in'
    ? withoutSlash(foldText(value)) === withoutSlash(foldText(typed))
    : value === typed.toLowerCase();
}

/** How well a value answers what a person typed, the lowest first. */
function placeOf(value: string, typed: string): number | null {
  const folded = withoutSlash(foldText(value));
  if (folded === typed) return 0;
  const last = folded.slice(folded.lastIndexOf('/') + 1);
  if (last.startsWith(typed)) return 1;
  if (folded.startsWith(typed)) return 2;
  return folded.includes(typed) ? 3 : null;
}

/** The values for the filter at the end of a query, or `null` for no filter. */
export function filterChoices(
  query: string,
  notes: readonly PaletteNote[],
  tags: readonly TagNotes[],
  now: number = Date.now(),
): FilterChoices | null {
  const typing = filterBeingTyped(query);
  if (typing === null) return null;
  const { name, not, from } = typing;
  const typed = typing.value.replace(/^#/, '');
  const matching = valuesOf(name, notes, tags, now)
    .flatMap((entry) => {
      const place = placeOf(entry.value, withoutSlash(foldText(typed)));
      if (place === null) return [];
      return [{ ...entry, place, same: isTyped(name, entry.value, typed) }];
    })
    .sort((left, right) => left.place - right.place);
  const before = query.slice(0, from) + (not ? '-' : '') + `${name}:`;
  return {
    exact: matching.some(({ same }) => same),
    choices: matching
      // The slash of a folder with a twin is still to take.
      .filter(
        ({ value, same }) =>
          !same || (value.startsWith('/') && !typed.startsWith('/')),
      )
      .slice(0, choiceLimit)
      .map(({ value, detail }) => ({
        name,
        label: name === 'tag' ? `#${value}` : value,
        detail,
        query: before + (/\s/.test(value) ? `"${value}" ` : `${value} `),
      })),
  };
}

/**
 * What is wrong with a filter that a person typed and that does not count, or
 * `null`. A filter that has choices is not complete yet, and not wrong.
 */
export function openFilterHint(
  query: string,
  choices: FilterChoices | null,
): string | null {
  const typing =
    choices === null || choices.choices.length === 0
      ? null
      : filterBeingTyped(query);
  const wrong = readFilters(query.slice(0, typing?.from)).open.findLast(
    ({ value }) => value !== '',
  );
  return wrong === undefined ? null : hints[wrong.name];
}

/** What a list with no row says about the filters, or `null` for none. */
export function emptyFilterHint(
  query: string,
  choices: FilterChoices | null,
): string | null {
  const { filters, open } = readFilters(query);
  const typing = filterBeingTyped(query);
  const unknown =
    typing !== null &&
    (typing.name === 'in' || typing.name === 'tag'
      ? choices?.exact === false && choices.choices.length === 0
      : open.at(-1)?.name === typing.name);
  if (unknown) return hints[typing.name];
  return filters.length > 0 ? 'No notes match.' : null;
}

/** Whether filters need the text of the notes, which only the device has. */
export function needsDevice(filters: readonly NoteFilter[]): boolean {
  return filters.some(({ kind }) => kind !== 'in');
}

/** The second step of Filter notes: a choice starts its filter in the field. */
export const filterPick: PalettePick = {
  placeholder: 'Choose a filter',
  choices: () => ({
    status: 'ready',
    notice: null,
    choices: [
      { id: 'in:', label: 'Notes in a folder', detail: 'in:' },
      { id: 'tag:', label: 'Notes with a tag', detail: 'tag:' },
      {
        id: 'is:',
        label: 'Notes with open or checked checkboxes',
        detail: 'is:',
      },
      {
        id: 'has:',
        label: 'Notes with a checkbox, a link or an image',
        detail: 'has:',
      },
      { id: 'after:', label: 'Notes changed since a day', detail: 'after:' },
      { id: 'before:', label: 'Notes changed before a day', detail: 'before:' },
      { id: '-"', label: 'Notes without a word', detail: '-"word"' },
    ],
  }),
  empty: { title: 'No filters', description: '', action: null },
  noMatch: 'No filter matches.',
  fillsField: true,
  choose: () => {},
};
