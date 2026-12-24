/**
 * Sorts the rows of a table by the text of one column.
 *
 * A person reads the text and not its marks, so `**b**` sorts as `b`. A column
 * of amounts, such as `$1,200.50` or `3 kg`, sorts by its numbers. Every other
 * column sorts as words, where `item 2` comes before `item 10` and a date such
 * as `2026-01-31` comes in its order. An empty cell goes to the end in both
 * directions, and equal cells keep their order.
 */
import type { TableEdit } from './table-grid.ts';

export type SortDirection = 'ascending' | 'descending';

/** The text that a person reads in a cell. */
function readText(cell: string): string {
  return cell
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
 * do not agree. `1,200` alone reads as a thousand and `1.200` alone as one
 * and a part, unless another cell of the column shows the other form.
 */
function decimalMark(amounts: readonly Amount[]): '.' | ',' | null {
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
  return decimals.has(',') ? ',' : '.';
}

/** The numbers of a column of amounts of one unit, or `null` for words. */
function numbersOf(texts: readonly string[]): readonly number[] | null {
  const amounts = texts.map(readAmount);
  const read = amounts.filter((value) => value !== null);
  if (read.length < amounts.length) return null;
  if (new Set(read.map(({ unit }) => unit)).size > 1) return null;
  const mark = decimalMark(read);
  if (mark === null) return null;
  const whole =
    mark === '.'
      ? /^(?:\d+|\d{1,3}(?:,\d{2,3})+)(?:\.\d+)?$/
      : /^(?:\d+|\d{1,3}(?:\.\d{2,3})+)(?:,\d+)?$/;
  if (!read.every(({ digits }) => whole.test(digits))) return null;
  return read.map(({ digits, negative }) => {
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
): readonly number[] {
  const texts = cells.map(readText);
  const filled = texts.flatMap((text, place) => (text === '' ? [] : [place]));
  const empty = texts.flatMap((text, place) => (text === '' ? [place] : []));
  const numbers = numbersOf(filled.map((place) => texts[place] ?? ''));
  const number = new Map(
    filled.map((place, index) => [place, numbers?.[index] ?? 0]),
  );
  const compare = (left: number, right: number): number =>
    numbers === null
      ? words.compare(texts[left] ?? '', texts[right] ?? '')
      : (number.get(left) ?? 0) - (number.get(right) ?? 0);
  const turn = direction === 'ascending' ? 1 : -1;
  return [
    ...filled.sort((left, right) => turn * compare(left, right)),
    ...empty,
  ];
}

/**
 * Sorts the body rows by the column of the caret. The header row stays first,
 * and the caret stays in its row. A table in this order already has no edit.
 */
export function sortRowsEdit(direction: SortDirection): TableEdit {
  return (data, at) => {
    const places = sortedPlaces(
      data.body.map((row) => row[at.column] ?? ''),
      direction,
    );
    if (places.every((place, index) => place === index)) return null;
    return {
      data: {
        ...data,
        body: places.flatMap((place) => {
          const row = data.body[place];
          return row === undefined ? [] : [row];
        }),
      },
      target: {
        row: at.row === 0 ? 0 : places.indexOf(at.row - 1) + 1,
        column: at.column,
      },
      select: 'end',
    };
  };
}
