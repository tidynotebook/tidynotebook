/**
 * Sorts the rows of a table by the text of one column.
 *
 * A person reads the text and not its marks, so `**b**` sorts as `b`. Amounts
 * of one unit, such as `$1,200.50` or `3 kg`, sort by their numbers, and words
 * such as `TBD` in their column come after them. Every other column sorts as
 * words, where `item 2` comes before `item 10` and a date such as `2026-01-31`
 * comes in its order. An empty cell comes last. The words after the amounts
 * and the empty cells keep these places in both directions, and equal cells
 * keep their order.
 */
import type { EditorState, TransactionSpec } from '@codemirror/state';
import { cellAt, tableData, wholeTableAt } from './table-grid.ts';

export type SortDirection = 'ascending' | 'descending';

/** An escaped character or code, which stay, or a tag of HTML. */
const literalOrTag = /\\.|(`+)[^`]+\1|<\/?[a-z][a-z\d-]*(?:\s[^<>]*)?\/?>/gi;

/** The text that a person reads in a cell. */
function readText(cell: string): string {
  return cell
    .replace(literalOrTag, (part) => (part.startsWith('<') ? '' : part))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
    .replace(/[*_~`]|==/g, '')
    .replace(/\\(?=\W)/g, '')
    .trim();
}

/** A sign, a currency, digits with their marks, and a unit with no digit. */
const amount =
  /^([-+\u2212]?)\s*(\p{Sc}?)\s*([-+\u2212]?)(\d(?:[\d.,'\u2019\s]*\d)?)\s*([^\d]{0,24})$/u;

type Amount = {
  readonly negative: boolean;
  /** The digits with their points and commas only. */
  readonly digits: string;
  readonly unit: string;
};

function readAmount(text: string): Amount | null {
  const match = amount.exec(text);
  if (match === null) return null;
  const [, sign = '', currency = '', inner = '', digits = '', unit = ''] =
    match;
  return {
    negative: /[-\u2212]/.test(sign + inner),
    digits: digits.replace(/['\u2019\s]/g, ''),
    unit: `${currency}${unit}`.trim().toLowerCase(),
  };
}

/**
 * The mark of the decimals in a column of amounts, or `null` when its cells
 * do not agree. A column with only cells such as `1.200` does not show it, so
 * these cells read as the person writes numbers.
 */
function decimalMark(
  amounts: readonly Amount[],
  locale: string | undefined,
): '.' | ',' | null {
  const decimals = new Set<string>();
  for (const { digits } of amounts) {
    const marks = digits.match(/[.,]/g) ?? [];
    const last = marks.at(-1);
    if (last === undefined) continue;
    if (new Set(marks).size === 2) decimals.add(last);
    else if (marks.length > 1) decimals.add(last === '.' ? ',' : '.');
    else if (!/^[1-9]\d{0,2}[.,]\d{3}$/.test(digits)) decimals.add(last);
  }
  if (decimals.size > 1) return null;
  if (decimals.size === 1) return decimals.has(',') ? ',' : '.';
  const own = new Intl.NumberFormat(locale)
    .formatToParts(1.5)
    .find(({ type }) => type === 'decimal');
  return own?.value === ',' ? ',' : '.';
}

/**
 * The number of each amount in a column, with `null` for a word. The result
 * is `null` when most of the cells are no amounts of one unit.
 */
function numbersOf(
  texts: readonly string[],
  locale: string | undefined,
): readonly (number | null)[] | null {
  const amounts = texts.map(readAmount);
  const read = amounts.filter((value) => value !== null);
  if (read.length * 2 <= texts.filter((text) => text !== '').length)
    return null;
  if (new Set(read.map(({ unit }) => unit)).size !== 1) return null;
  const mark = decimalMark(read, locale);
  if (mark === null) return null;
  const whole =
    mark === '.'
      ? /^(?:\d+|\d{1,3}(?:,\d{2,3})+)(?:\.\d+)?$/
      : /^(?:\d+|\d{1,3}(?:\.\d{2,3})+)(?:,\d+)?$/;
  if (!read.every(({ digits }) => whole.test(digits))) return null;
  return amounts.map((value) => {
    if (value === null) return null;
    const { digits, negative } = value;
    const plain = digits
      .replaceAll(mark === '.' ? ',' : '.', '')
      .replace(',', '.');
    return negative ? -Number(plain) : Number(plain);
  });
}

const words = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/** The places of the cells of one column, in the order of the sort. */
export function sortedPlaces(
  cells: readonly string[],
  direction: SortDirection,
  locale?: string,
): readonly number[] {
  const texts = cells.map(readText);
  const numbers = numbersOf(texts, locale);
  const rows = texts.map((text, place) => ({
    place,
    text,
    number: numbers?.[place] ?? null,
  }));
  const turn = direction === 'ascending' ? 1 : -1;
  const amounts = rows.flatMap(({ place, number }) =>
    number === null ? [] : [{ place, number }],
  );
  const others = rows.filter(({ number }) => number === null);
  return [
    ...amounts.sort((left, right) => turn * (left.number - right.number)),
    ...others
      .filter(({ text }) => text !== '')
      .sort((left, right) => turn * words.compare(left.text, right.text)),
    ...others.filter(({ text }) => text === ''),
  ].map(({ place }) => place);
}

/** The longest run of places that rise, as indexes into `places`. */
function longestRise(places: readonly number[]): readonly number[] {
  const ends: number[] = [];
  const before: number[] = [];
  places.forEach((place, index) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((places[ends[middle] ?? 0] ?? 0) < place) low = middle + 1;
      else high = middle;
    }
    before[index] = ends[low - 1] ?? -1;
    ends[low] = index;
  });
  const rise: number[] = [];
  for (let at = ends.at(-1) ?? -1; at >= 0; at = before[at] ?? -1)
    rise.push(at);
  return rise.reverse();
}

/**
 * Sorts the body rows by the column of the cell at `pos`. The header row stays
 * first, and the caret goes to the end of that cell in its new place. A table
 * in this order already has no edit.
 *
 * Each row that moves is removed and written again as a whole line, and all
 * other text stays. A diff by letter would mix the letters of different rows
 * when two people sort the same table before their changes meet.
 *
 * A row goes with the line break after it and the quote mark there, as in the
 * other commands of a table. A row with the line break before it would share a
 * line break with their rows, and two rows would become one. The last row has
 * no line break after it in the table, so it always keeps its line, and rows
 * go below it.
 */
export function sortRowsSpec(
  state: EditorState,
  direction: SortDirection,
  pos: number = state.selection.main.head,
): TransactionSpec | null {
  const table = wholeTableAt(state, pos);
  if (table === null) return null;
  const at = cellAt(table, pos) ?? { row: 0, column: 0 };
  const { body, lead } = tableData(state, table);
  const places = sortedPlaces(
    body.map((row) => row[at.column] ?? ''),
    direction,
  );
  if (places.every((place, index) => place === index)) return null;

  const rows = table.rows
    .filter(({ kind }) => kind === 'body')
    .map(({ from }) => ({ from, to: state.doc.lineAt(from).to }));
  const separator = `\n${lead}`;
  const sorted = places.flatMap((place) => {
    const row = rows[place];
    return row === undefined ? [] : [state.sliceDoc(row.from, row.to)];
  });
  const last = places.indexOf(rows.length - 1);
  const specs: { from: number; to?: number; insert: string }[] = [];
  let oldRow = 0;
  let newRow = 0;
  for (const kept of longestRise(places.slice(0, last + 1))) {
    const place = places[kept] ?? 0;
    const from = rows[oldRow]?.from ?? table.to;
    const to = rows[place]?.from ?? from;
    const insert = sorted
      .slice(newRow, kept)
      .map((row) => `${row}${separator}`)
      .join('');
    if (to > from || insert !== '') specs.push({ from, to, insert });
    oldRow = place + 1;
    newRow = kept + 1;
  }
  const below = sorted.slice(last + 1).map((row) => `${separator}${row}`);
  if (below.length > 0)
    specs.push({ from: rows.at(-1)?.to ?? table.to, insert: below.join('') });

  const changes = state.changes(specs);
  const row = table.rows.filter(({ kind }) => kind !== 'delimiter')[at.row];
  const caret = row?.cells[at.column]?.textTo ?? pos;
  if (at.row === 0)
    return { changes, selection: { anchor: caret }, filter: false };
  const line = state.doc.lineAt(caret);
  const next = changes
    .apply(state.doc)
    .line(line.number - at.row + 1 + places.indexOf(at.row - 1));
  return {
    changes,
    selection: { anchor: next.to - (line.to - caret) },
    filter: false,
  };
}
