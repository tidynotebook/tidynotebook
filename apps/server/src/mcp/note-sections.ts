import { parseMarkdown, MarkdownLimitError } from '@tidynotebook/markdown';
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

function section(
  source: string,
  root: MarkdownNode,
  heading: string,
  occurrence?: number,
  includeNested = false,
) {
  const headings: {
    start: number;
    end: number;
    depth: number;
    line: string;
  }[] = [];
  // Markdown offsets exclude one leading BOM. Document ranges include it.
  const bomUnits = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  function addHeading(node: MarkdownNode) {
    if (node.type !== 'heading' || node.depth === undefined) return;
    const { start, end } = bounds(node, bomUnits);
    let lineStart = start;
    while (
      lineStart > bomUnits &&
      source[lineStart - 1] !== '\n' &&
      source[lineStart - 1] !== '\r'
    )
      lineStart -= 1;
    headings.push({
      start: lineStart,
      end,
      depth: node.depth,
      line: source.slice(lineStart, end),
    });
  }
  if (includeNested) visit(root, addHeading);
  else root.children?.forEach(addHeading);
  const exact = headings.filter((item) => item.line === heading);
  // A name without markers can stand for a heading of each level.
  const matches =
    exact.length > 0 || /^\s{0,3}#/.test(heading)
      ? exact
      : headings.filter(
          (item) => headingName(item.line) === headingName(heading),
        );
  if (!matches.length)
    throw new NoteStateFailure(
      headings.length === 0
        ? 'The note has no headings. Leave out heading.'
        : `No heading of the note matches. Use one of its headings: ${hintList(headings.map(({ line }) => line.split(/[\r\n]/, 1)[0] ?? ''))}.`,
    );
  const match = matches[(occurrence ?? 1) - 1];
  if (match === undefined || (occurrence === undefined && matches.length !== 1))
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
}

export function noteSection(
  source: string,
  heading: string,
  occurrence?: number,
  includeNested = false,
) {
  return section(source, markdown(source), heading, occurrence, includeNested);
}

function selectTableRow(
  source: string,
  root: MarkdownNode,
  firstCell: string,
  heading?: string,
  occurrence?: number,
) {
  const target =
    heading === undefined
      ? { start: 0, end: source.length }
      : section(source, root, heading, occurrence);
  const bomUnits = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  const matches: { start: number; end: number }[] = [];
  const firstCells: string[] = [];
  visit(root, (node) => {
    if (node.type !== 'table') return;
    for (const row of node.children?.slice(1) ?? []) {
      const position = bounds(row, bomUnits);
      if (position.start < target.start || position.end > target.end) continue;
      const cell = row.children?.[0];
      if (cell === undefined) continue;
      const { start, end } = bounds(cell, bomUnits);
      const raw = source.slice(start, end).trim();
      // The cell position can include its opening pipe.
      const text = raw.startsWith('|') ? raw.slice(1).trim() : raw;
      firstCells.push(text);
      if (text === firstCell) matches.push(position);
    }
  });
  const match = matches[0];
  if (match === undefined)
    throw new NoteStateFailure(
      firstCells.length === 0
        ? 'There is no table with data rows here. Use another operation, or another heading.'
        : `No row has this first cell. The first cells are ${hintList(firstCells)}.`,
    );
  if (matches.length !== 1)
    throw new NoteStateFailure(
      `This first cell is in ${String(matches.length)} rows. Add a heading to narrow the match, or replace the exact text of the row.`,
    );
  return match;
}

export function noteSelections(source: string) {
  let root: MarkdownNode | undefined;
  const parsed = () => (root ??= markdown(source));
  return {
    section: (heading: string, occurrence?: number) =>
      section(source, parsed(), heading, occurrence),
    tableRow: (firstCell: string, heading?: string, occurrence?: number) =>
      selectTableRow(source, parsed(), firstCell, heading, occurrence),
  };
}
