import {
  headingLinkPrefix,
  headingLinks,
  headingSlug,
  linkedHeadings,
  parseMarkdown,
  MarkdownLimitError,
} from '@tidynotebook/markdown';
import { headingName, hintList } from './note-hints.ts';
import { ToolFailure } from './read-support.ts';

export const headingSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 1024 * 1024,
};
export const headingOccurrenceSchema = { type: 'integer', minimum: 1 };
export class NoteStateFailure extends ToolFailure {}

export function headingSelection(input: Record<string, unknown>) {
  const heading = typeof input.heading === 'string' ? input.heading : undefined;
  const occurrence =
    typeof input.headingOccurrence === 'number'
      ? input.headingOccurrence
      : undefined;
  if (heading === undefined && occurrence !== undefined)
    throw new NoteStateFailure(
      'Give the exact Markdown heading with headingOccurrence.',
    );
  return { heading, occurrence };
}

type MarkdownNode = {
  readonly type: string;
  readonly depth?: number | undefined;
  readonly position?:
    | {
        readonly start: { readonly offset?: number | undefined };
        readonly end: { readonly offset?: number | undefined };
      }
    | undefined;
  readonly children?: readonly MarkdownNode[] | undefined;
};
function markdown(source: string) {
  try {
    return parseMarkdown(source);
  } catch (error) {
    if (error instanceof MarkdownLimitError)
      throw new NoteStateFailure(
        'The note is too complex to select a Markdown section or row. Use an exact text match or edit it in the application.',
      );
    throw error;
  }
}

function bounds(node: MarkdownNode, bomUnits: number) {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined)
    throw new Error('The Markdown position is missing.');
  return { start: start + bomUnits, end: end + bomUnits };
}

function visit(node: MarkdownNode, read: (node: MarkdownNode) => void): void {
  read(node);
  for (const child of node.children ?? []) visit(child, read);
}

type Heading = {
  readonly start: number;
  readonly end: number;
  readonly depth: number;
  readonly line: string;
};

/** The start of the line of a position, after a leading BOM. */
function lineStart(source: string, position: number): number {
  let start = position;
  const first = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (
    start > first &&
    source[start - 1] !== '\n' &&
    source[start - 1] !== '\r'
  )
    start -= 1;
  return start;
}

function headingsOf(
  source: string,
  root: MarkdownNode,
  includeNested: boolean,
): readonly Heading[] {
  const headings: Heading[] = [];
  // Markdown offsets exclude one leading BOM. Document ranges include it.
  const bomUnits = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  function addHeading(node: MarkdownNode) {
    if (node.type !== 'heading' || node.depth === undefined) return;
    const { start, end } = bounds(node, bomUnits);
    const from = lineStart(source, start);
    headings.push({
      start: from,
      end,
      depth: node.depth,
      line: source.slice(from, end),
    });
  }
  if (includeNested) visit(root, addHeading);
  else root.children?.forEach(addHeading);
  return headings;
}

function headingLines(headings: readonly Heading[]): string {
  return hintList(headings.map(({ line }) => line.split(/[\r\n]/, 1)[0] ?? ''));
}

function sectionFinder(
  source: string,
  root: MarkdownNode,
  includeNested = false,
) {
  const headings = headingsOf(source, root, includeNested);
  let byName: Map<string, Heading[]> | undefined;
  function named(heading: string): readonly Heading[] {
    const name = /^\s{0,3}#/.test(heading) ? null : headingName(heading);
    if (name === null) return [];
    if (byName === undefined) {
      byName = new Map();
      for (const item of headings) {
        const key = headingName(item.line);
        if (key === null) continue;
        const same = byName.get(key);
        if (same === undefined) byName.set(key, [item]);
        else same.push(item);
      }
    }
    return byName.get(name) ?? [];
  }
  return (heading: string, occurrence?: number) => {
    const exact = headings.filter((item) => item.line === heading);
    const matches = exact.length > 0 ? exact : named(heading);
    if (matches.length === 0)
      throw new NoteStateFailure(
        headings.length === 0
          ? 'The note has no headings. Leave out heading.'
          : `No heading of the note matches. Use one of its headings: ${headingLines(headings)}.`,
      );
    if (exact.length === 0 && matches.length > 1)
      throw new NoteStateFailure(
        `More than one heading has this name: ${headingLines(matches)}. Give one complete heading line. If that line occurs more than once, give headingOccurrence too.`,
      );
    const match = matches[(occurrence ?? 1) - 1];
    if (
      match === undefined ||
      (occurrence === undefined && matches.length !== 1)
    )
      throw new NoteStateFailure(
        `The heading must occur once unless you give headingOccurrence. Use a number from 1 to ${matches.length} in note order.`,
      );
    return {
      start: match.start,
      headingEnd: match.end,
      end:
        headings.find(
          (item) => item.start > match.start && item.depth <= match.depth,
        )?.start ?? source.length,
    };
  };
}

type OutlineEntry = {
  readonly start: number;
  readonly heading: string;
  readonly headingOccurrence?: number;
  readonly characters: number;
};

/** Each heading as a section read needs it, with the length of its section. */
function outlineOf(
  source: string,
  headings: readonly Heading[],
): readonly OutlineEntry[] {
  const total = new Map<string, number>();
  for (const { line } of headings) total.set(line, (total.get(line) ?? 0) + 1);
  const seen = new Map<string, number>();
  // The start of the next section for each depth that can end a section.
  const next: number[] = Array.from({ length: 7 }, () => source.length);
  const ends = headings
    .toReversed()
    .map(({ start, depth }) => {
      const end = next[depth] ?? source.length;
      next.fill(start, depth);
      return end;
    })
    .reverse();
  return headings.map(({ line, start }, index) => {
    const occurrence = (seen.get(line) ?? 0) + 1;
    seen.set(line, occurrence);
    return {
      start,
      heading: line,
      ...(total.get(line) === 1 ? {} : { headingOccurrence: occurrence }),
      characters: (ends[index] ?? source.length) - start,
    };
  });
}

export function noteSection(
  source: string,
  heading: string,
  occurrence?: number,
  includeNested = false,
) {
  return sectionFinder(
    source,
    markdown(source),
    includeNested,
  )(heading, occurrence);
}

type Row = {
  readonly start: number;
  readonly end: number;
  readonly firstCell: string;
  readonly cells: number;
  readonly columns: number;
};

function rowsOf(source: string, root: MarkdownNode): readonly Row[] {
  const bomUnits = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const rows: Row[] = [];
  visit(root, (node) => {
    if (node.type !== 'table') return;
    const [head, ...data] = node.children ?? [];
    const columns = head?.children?.length ?? 0;
    for (const row of data) {
      const cell = row.children?.[0];
      if (cell === undefined) continue;
      const { start, end } = bounds(cell, bomUnits);
      const raw = source.slice(start, end).trim();
      // The cell position can include its opening pipe.
      const firstCell = raw.startsWith('|') ? raw.slice(1).trim() : raw;
      const cells = row.children?.length ?? 0;
      rows.push({ ...bounds(row, bomUnits), firstCell, cells, columns });
    }
  });
  return rows;
}

function selectTableRow(
  all: readonly Row[],
  firstCell: string,
  target: { readonly start: number; readonly end: number },
) {
  const rows = all.filter(
    ({ start, end }) => start >= target.start && end <= target.end,
  );
  const matches = rows.filter((row) => row.firstCell === firstCell);
  const match = matches[0];
  if (match === undefined)
    throw new NoteStateFailure(
      rows.length === 0
        ? 'There is no table with data rows here. Use another operation, or another heading.'
        : `No row has this first cell. The first cells are ${hintList(rows.map((row) => row.firstCell))}.`,
    );
  if (matches.length !== 1)
    throw new NoteStateFailure(
      `This first cell is in ${String(matches.length)} rows. Add a heading to narrow the match, or replace the exact text of the row.`,
    );
  return match;
}

/**
 * Refuses a text that would end the table, or that has a cell which no reader
 * shows. A row that already has more cells than the table can keep them.
 */
export function assertTableRow(
  { cells, columns }: Pick<Row, 'cells' | 'columns'>,
  value: string,
): void {
  const line = (cell: string) => `|${` ${cell} |`.repeat(columns)}`;
  let root: MarkdownNode;
  try {
    root = parseMarkdown([line('a'), line('-'), value].join('\n'));
  } catch (error) {
    // The save names the limit that the note is over.
    if (error instanceof MarkdownLimitError) return;
    throw error;
  }
  const [table, ...others] = root.children ?? [];
  const given = table?.children?.[1]?.children?.length;
  if (given === undefined || others.length > 0)
    throw new NoteStateFailure(
      `The new text is not a table row. Give one line with ${String(columns)} cells between pipes.`,
    );
  if (given > Math.max(cells, columns))
    throw new NoteStateFailure(
      `The new row has ${String(given)} cells and the table has ${String(columns)} columns. Give one cell for each column. Write a pipe in a cell as \\|.`,
    );
}

/** Finds the heading of a link that the app copied, or of its slug. */
function linkedSection(
  source: string,
  root: ReturnType<typeof markdown>,
  fragment: string,
) {
  const headings = linkedHeadings(source, root);
  const name = slugOf(fragment.slice(1));
  const matches = fragment.startsWith(headingLinkPrefix)
    ? headingLinks(headings)
        .filter((entry) => entry.fragment === fragment)
        .map(({ heading }) => heading)
    : headings.filter(({ slug }) => name !== '' && oneDash(slug) === name);
  const [match] = matches;
  if (match === undefined || matches.length > 1) return null;
  const bomUnits = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const start = lineStart(source, match.start + bomUnits);
  const next = headingsOf(source, root, false).find(
    (item) => item.start > start && item.depth <= match.level,
  );
  return { start, end: next?.start ?? source.length };
}

const oneDash = (slug: string): string => slug.replace(/-+/g, '-');

/** The slug of an address fragment, which can have letters with accents. */
function slugOf(fragment: string): string {
  try {
    return oneDash(headingSlug(decodeURIComponent(fragment)));
  } catch {
    return oneDash(headingSlug(fragment));
  }
}

/** Reads the note once for all changes of one call. */
export function noteSelections(source: string) {
  let root: ReturnType<typeof markdown> | undefined;
  let find: ReturnType<typeof sectionFinder> | undefined;
  let tableRows: readonly Row[] | undefined;
  const parsed = () => (root ??= markdown(source));
  const section = (heading: string, occurrence?: number) =>
    (find ??= sectionFinder(source, parsed()))(heading, occurrence);
  let entries: ReturnType<typeof outlineOf> | undefined;
  const outline = () =>
    (entries ??= outlineOf(source, headingsOf(source, parsed(), false)));
  return {
    section,
    outline,
    /** The section of an address fragment, or null when no single one matches. */
    fragment: (fragment: string) =>
      linkedSection(source, parsed(), `#${fragment}`),
    tableRow: (firstCell: string, heading?: string, occurrence?: number) =>
      selectTableRow(
        (tableRows ??= rowsOf(source, parsed())),
        firstCell,
        heading === undefined
          ? { start: 0, end: source.length }
          : section(heading, occurrence),
      ),
  };
}
