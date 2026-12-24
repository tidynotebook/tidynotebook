/**
 * The filters of a query, such as `in:Projects tag:idea before:2026-05 -draft`.
 *
 * The palette, the search of the device and the server read a query through
 * this module, so a filter means one thing everywhere. A word before a colon
 * that names no filter is text, so `12:30` and `https://a.example` stay words.
 */
import { foldText, maxQueryLength } from './words.ts';

const contents = ['task', 'link', 'image', 'tag'] as const;
const states = ['todo', 'done'] as const;

/** What a note can hold for `has:`. */
export type NoteContent = (typeof contents)[number];
/** The state of the tasks of a note for `is:`. */
export type NoteState = (typeof states)[number];

export type NoteFilter = { readonly not: boolean } & (
  | { readonly kind: 'in'; readonly folder: string }
  | { readonly kind: 'tag'; readonly name: string }
  | { readonly kind: 'has'; readonly content: NoteContent }
  | { readonly kind: 'is'; readonly state: NoteState }
  /** Changed at or after `from` and before `to`, in milliseconds. */
  | { readonly kind: 'changed'; readonly from: number; readonly to: number }
  /** Folded text that a note must not hold; `not` is always true. */
  | { readonly kind: 'text'; readonly text: string; readonly phrase: boolean }
);

export const filterNames = [
  'in',
  'tag',
  'has',
  'is',
  'before',
  'after',
] as const;
export type FilterName = (typeof filterNames)[number];

/** A filter whose value is empty or cannot be read. */
export type OpenFilter = {
  readonly name: FilterName;
  readonly value: string;
};

export type FilteredQuery = {
  /** The query without its filters, for the words. */
  readonly text: string;
  readonly filters: readonly NoteFilter[];
  /** The filters that do not count, because their value is not complete. */
  readonly open: readonly OpenFilter[];
};

/** The values that a filter with a fixed list takes. */
export const filterValues = { has: contents, is: states } as const;

/** One run of a query: an optional minus, an optional name, and its value. */
const run = /(-?)(?:([a-z]+):)?(?:"([^"]*)(?:"|$)|(\S+)|(?=\s|$))/giy;

/** The first moment of a day of the device, and of the day or month after. */
function period(
  value: string,
  now: number,
): { from: number; to: number } | null {
  const today = new Date(now);
  const day = (back: number) => ({
    from: new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - back,
    ).getTime(),
    to: new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - back + 1,
    ).getTime(),
  });
  if (value === 'today') return day(0);
  if (value === 'yesterday') return day(1);
  const back = /^(\d{1,4})d$/.exec(value);
  if (back !== null) return day(Number(back[1]));
  const date = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(value);
  if (date === null) return null;
  const year = Number(date[1]);
  if (year < 1000) return null;
  const month = date[2] === undefined ? null : Number(date[2]) - 1;
  const dayOfMonth = date[3] === undefined ? null : Number(date[3]);
  if (month === null)
    return {
      from: new Date(year, 0, 1).getTime(),
      to: new Date(year + 1, 0, 1).getTime(),
    };
  if (month < 0 || month > 11) return null;
  if (dayOfMonth === null)
    return {
      from: new Date(year, month, 1).getTime(),
      to: new Date(year, month + 1, 1).getTime(),
    };
  const from = new Date(year, month, dayOfMonth);
  // The 31st of a short month is no day, and `Date` would read the next one.
  if (from.getMonth() !== month || from.getDate() !== dayOfMonth) return null;
  return {
    from: from.getTime(),
    to: new Date(year, month, dayOfMonth + 1).getTime(),
  };
}

const oneOf = <Value extends string>(
  values: readonly Value[],
  value: string,
): Value | null =>
  values.find((known) => known === value || `${known}s` === value) ?? null;

function readFilter(
  name: FilterName,
  value: string,
  not: boolean,
  now: number,
): NoteFilter | null {
  if (name === 'in') {
    const folder = foldText(value).replace(/^\/+|\/+$/g, '');
    return folder === '' ? null : { kind: 'in', folder, not };
  }
  if (name === 'tag') {
    const tag = value.replace(/^#/, '');
    return tag === '' ? null : { kind: 'tag', name: tag, not };
  }
  const word = value.toLowerCase();
  if (name === 'has') {
    const content = oneOf(contents, word);
    return content === null ? null : { kind: 'has', content, not };
  }
  if (name === 'is') {
    const state = oneOf(states, word);
    return state === null ? null : { kind: 'is', state, not };
  }
  const found = period(word, now);
  if (found === null) return null;
  return name === 'before'
    ? { kind: 'changed', from: -Infinity, to: found.from, not }
    : { kind: 'changed', from: found.from, to: Infinity, not };
}

const isFilterName = (name: string): name is FilterName =>
  filterNames.some((known) => known === name);

/** One run of a query, with its place in it. */
type QueryRun = {
  readonly from: number;
  readonly to: number;
  readonly text: string;
  readonly not: boolean;
  readonly name: string | undefined;
  readonly value: string;
  readonly quoted: boolean;
};

/** The runs of a query between its spaces. A quote holds its spaces. */
function runsOf(query: string): readonly QueryRun[] {
  const typed = query
    .slice(0, maxQueryLength)
    .replace(/[\u201c\u201d\u201e\u00ab\u00bb]/g, '"');
  const runs: QueryRun[] = [];
  let at = 0;
  while (at < typed.length) {
    if (/\s/.test(typed.charAt(at))) {
      at += 1;
      continue;
    }
    run.lastIndex = at;
    const match = run.exec(typed);
    const text = match?.[0] || typed.slice(at);
    runs.push({
      from: at,
      to: at + text.length,
      text,
      not: match?.[1] === '-',
      name: match?.[2]?.toLowerCase(),
      value: (match?.[3] ?? match?.[4] ?? '').trim(),
      quoted: match?.[3] !== undefined,
    });
    at += text.length;
  }
  return runs;
}

/** Splits a query into its words and its filters. */
export function readFilters(
  query: string,
  now: number = Date.now(),
): FilteredQuery {
  const words: string[] = [];
  const filters: NoteFilter[] = [];
  const open: OpenFilter[] = [];
  for (const { text, not, name, value, quoted } of runsOf(query)) {
    if (name !== undefined && isFilterName(name)) {
      const filter = readFilter(name, value, not, now);
      if (filter === null) open.push({ name, value });
      else filters.push(filter);
    } else if (not && name === undefined && /[\p{L}\p{N}]/u.test(value))
      filters.push({
        kind: 'text',
        text: foldText(value).replace(/\s+/g, ' '),
        phrase: quoted,
        not,
      });
    else words.push(text);
  }
  return { text: words.join(' '), filters, open };
}

/** The filter that a person types at the end of a query, or `null`. */
export function filterBeingTyped(query: string):
  | (OpenFilter & {
      readonly not: boolean;
      /** Where the filter starts in the query. */
      readonly from: number;
    })
  | null {
  const last = runsOf(query).at(-1);
  if (last === undefined || last.to !== query.length) return null;
  const { name, value, not, from } = last;
  return name !== undefined && isFilterName(name)
    ? { name, value, not, from }
    : null;
}

/** Whether a note stands in a folder, or in one below it, by folded paths. */
export function inFolder(notePath: string, folder: string): boolean {
  const place = notePath.slice(0, notePath.lastIndexOf('/') + 1);
  return `/${place}`.includes(`/${folder}/`);
}
