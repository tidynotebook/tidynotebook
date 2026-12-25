/**
 * The filters of a query, such as `in:Projects tag:idea before:2026-05`.
 *
 * The palette, the search of the device and the server read a query through
 * this module, so a filter means one thing everywhere. A word before a colon
 * that names no filter is text, so `12:30` and `https://a.example` stay words.
 * A minus counts only before a filter or a quote, so `rm -rf` and `--force`
 * stay words too.
 */
import { floatingTimeAt, resolveTaskTime } from '../tasks/time.ts';
import { foldText, maxQueryLength } from './words.ts';

const contents = ['task', 'link', 'image', 'tag'] as const;
const states = ['todo', 'done'] as const;

/** What a note can hold for `has:`. */
export type NoteContent = (typeof contents)[number];
/** The state of the tasks of a note for `is:`. */
export type NoteState = (typeof states)[number];

export type NoteFilter = { readonly not: boolean } &
  /** A folder that starts with `/` stands at the top level. */
  (
    | { readonly kind: 'in'; readonly folder: string }
    | { readonly kind: 'tag'; readonly name: string }
    | { readonly kind: 'has'; readonly content: NoteContent }
    | { readonly kind: 'is'; readonly state: NoteState }
    /** Changed at or after `from` and before `to`, in milliseconds. */
    | { readonly kind: 'changed'; readonly from: number; readonly to: number }
    /** Folded words that a note must not hold; `not` is always true. */
    | { readonly kind: 'text'; readonly text: string }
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

/** The first moment of a day in `zone`, or in the zone of the device. */
function startOf(
  year: number,
  month: number,
  day: number,
  zone: string | null,
): number {
  if (zone === null) return new Date(year, month, day).getTime();
  const date = new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
  return (
    resolveTaskTime(date, '00:00', zone) ?? new Date(year, month, day).getTime()
  );
}

function dayOf(now: number, zone: string | null) {
  if (zone === null) {
    const today = new Date(now);
    return [today.getFullYear(), today.getMonth(), today.getDate()] as const;
  }
  const today = new Date(`${floatingTimeAt(now, zone).date}T00:00:00Z`);
  return [
    today.getUTCFullYear(),
    today.getUTCMonth(),
    today.getUTCDate(),
  ] as const;
}

/** The first moment of the day, month or year that a value names. */
function startNamedBy(
  value: string,
  now: number,
  zone: string | null,
): number | null {
  const back =
    value === 'today'
      ? 0
      : value === 'yesterday'
        ? 1
        : /^\d{1,4}d$/.test(value)
          ? Number.parseInt(value, 10)
          : null;
  if (back !== null) {
    const [year, month, day] = dayOf(now, zone);
    return startOf(year, month, day - back, zone);
  }
  const date = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(value);
  if (date === null) return null;
  const year = Number(date[1]);
  const month = Number(date[2] ?? 1) - 1;
  const day = Number(date[3] ?? 1);
  // The 31st of a short month is no day, and `Date` would read the next one.
  const read = new Date(Date.UTC(year, month, day));
  if (year < 1000 || read.getUTCMonth() !== month || read.getUTCDate() !== day)
    return null;
  return startOf(year, month, day, zone);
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
  zone: string | null,
): NoteFilter | null {
  if (name === 'in') {
    const folder = foldText(value).replace(/^\/+/, '/').replace(/\/+$/, '');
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
  const start = startNamedBy(word, now, zone);
  if (start === null) return null;
  return name === 'before'
    ? { kind: 'changed', from: -Infinity, to: start, not }
    : { kind: 'changed', from: start, to: Infinity, not };
}

const isFilterName = (name: string): name is FilterName =>
  filterNames.some((known) => known === name);

const quoteMarks = /["\u201c\u201d\u201e\u00ab\u00bb]/g;

/** Whether a text holds a quote, which no value of a filter can hold. */
export const holdsQuote = (text: string): boolean =>
  text.search(quoteMarks) !== -1;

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
  const typed = query.slice(0, maxQueryLength).replace(quoteMarks, '"');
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

/**
 * Splits a query into its words and its filters. A day such as `today` is a
 * day in `zone`, the time zone of the account, or of the device for `null`.
 */
export function readFilters(
  query: string,
  now: number = Date.now(),
  zone: string | null = null,
): FilteredQuery {
  const words: string[] = [];
  const filters: NoteFilter[] = [];
  const open: OpenFilter[] = [];
  for (const { text, not, name, value, quoted } of runsOf(query)) {
    if (name !== undefined && isFilterName(name)) {
      const filter = readFilter(name, value, not, now, zone);
      if (filter === null) open.push({ name, value });
      else filters.push(filter);
    } else if (not && name === undefined && quoted) {
      // The first quote of a phrase that a person starts leaves nothing out.
      if (value !== '')
        filters.push({
          kind: 'text',
          text: foldText(value).replace(/\s+/g, ' '),
          not,
        });
    } else words.push(text);
  }
  return { text: words.join(' '), filters, open };
}

/**
 * A query with other names in its `tag:` filters. `rename` gives the new name
 * of a tag, or `null` for a tag that stays. Each other character stays.
 */
export function renameTagFilters(
  query: string,
  rename: (name: string) => string | null,
): string {
  let done = 0;
  let renamed = '';
  for (const { from, name, value } of runsOf(query)) {
    if (name !== 'tag') continue;
    const tag = value.replace(/^#/, '');
    const next = tag === '' ? null : rename(tag);
    if (next === null) continue;
    const at = query.indexOf(tag, query.indexOf(':', from) + 1);
    renamed += query.slice(done, at) + next;
    done = at + tag.length;
  }
  return renamed + query.slice(done);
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

/**
 * Whether a note stands in a folder, or in one below it, by folded paths. The
 * folder can stand at any level, unless it starts with `/`.
 */
export function inFolder(notePath: string, folder: string): boolean {
  const place = notePath.slice(0, notePath.lastIndexOf('/') + 1);
  return folder.startsWith('/')
    ? `/${place}`.startsWith(`${folder}/`)
    : `/${place}`.includes(`/${folder}/`);
}
