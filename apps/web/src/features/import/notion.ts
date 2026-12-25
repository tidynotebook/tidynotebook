/**
 * The export of Notion as Markdown and CSV.
 *
 * Notion puts 32 hex digits after the name of each page, and gives a database
 * as a CSV file beside a folder with the page of each row. The notes lose the
 * digits, and the database becomes a note with a table whose rows open the
 * pages. The links of the pages stay as Notion wrote them, because the import
 * finds each file by its first path.
 */
import {
  mapRelativeReferences,
  MarkdownLimitError,
  markdownLimits,
  portableRelativePath,
} from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
import type { SourceFile } from './sources.ts';

const codedNote = / [\da-f]{32}\.(?:md|html)$/;
const database = /^(.+ [\da-f]{32})(_all)?\.csv$/;
const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);

/** The path without the codes. An image keeps its own name. */
function cleanName(path: string): string {
  return path
    .replace(/^Export-[\da-f-]{36}\//, '')
    .replace(/ [\da-f]{32}(?=\/|\.(?:md|csv)$)/g, '');
}

/** The rows of a CSV file. A cell in quotes can hold a comma and a new line. */
export function csvRows(text: string): readonly (readonly string[])[] {
  const rows: string[][] = [];
  let row: string[] = [];
  const cell = /(?:"([^"]*(?:""[^"]*)*)"|([^,\r\n]*))(,|\r?\n|\r|$)/y;
  while (cell.lastIndex < text.length) {
    const match = cell.exec(text);
    if (match === null) break;
    const [, quoted, plain = '', end] = match;
    row.push(quoted?.replaceAll('""', '"') ?? plain);
    if (end === ',') {
      if (cell.lastIndex === text.length) row.push('');
      else continue;
    }
    rows.push(row);
    row = [];
  }
  return rows;
}

type LinkOf = (address: string) => string | null;

/** A text, with its link when it names a page of the export. */
type Piece = { readonly text: string; readonly address: string | null };

const reference = / \(([^\s()]+\.(?:md|csv))\)(, |$)/g;

/** The pages that a property names, which Notion writes as `Name (path.md)`. */
function piecesOf(value: string, linkOf: LinkOf): readonly Piece[] {
  const pieces: Piece[] = [];
  let end = 0;
  for (const match of value.matchAll(reference)) {
    const address = linkOf(match[1] ?? '');
    if (address === null) continue;
    pieces.push({ text: value.slice(end, match.index), address });
    if (match[2] !== '') pieces.push({ text: ', ', address: null });
    end = match.index + match[0].length;
  }
  return end < value.length
    ? [...pieces, { text: value.slice(end), address: null }]
    : pieces;
}

const written = (
  pieces: readonly Piece[],
  escaped: (text: string) => string,
  label = escaped,
) =>
  pieces
    .map(({ text, address }) =>
      address === null ? escaped(text) : `[${label(text)}](${address})`,
    )
    .join('');

const oneLine = (value: string) => value.trim().replace(/\s+/g, ' ');

/** A cell as text only. An address stays as it is, so it opens. */
function cellText(value: string): string {
  return value.replace(
    /https?:\/\/[^\s|<>]+|[\\|<*_[\]`]|~~|==|&(?=#?\w+;)/g,
    (part) => (part.startsWith('http') ? part : `\\${part}`),
  );
}

/** More links in one cell can go over the limit of a note. */
const maxCellLinks = 25;

function cellOf(value: string, linkOf: LinkOf): string {
  const pieces = piecesOf(oneLine(value), linkOf);
  const links = pieces.filter(({ address }) => address !== null).length;
  return links > maxCellLinks
    ? cellText(pieces.map(({ text }) => text).join(''))
    : written(pieces, cellText);
}

/** The columns of all rows, in the order of the view of the person. */
function orderOf(head: readonly string[], view: readonly string[]) {
  const places = new Map(head.map((name, column) => [name, column]));
  const seen = view.flatMap((name) => places.get(name) ?? []);
  return [...new Set([...seen, ...head.keys()])];
}

/** The column whose cells name the most pages. */
function titleColumn(
  rows: readonly (readonly string[])[],
  pages: ReadonlyMap<string, string | null>,
): number {
  const counts: number[] = [];
  for (const row of rows)
    for (const [column, value] of row.entries())
      if (pages.has(oneLine(value))) counts[column] = (counts[column] ?? 0) + 1;
  let best = 0;
  for (const [column, count = 0] of counts.entries())
    if (count > (counts[best] ?? 0)) best = column;
  return best;
}

/** A database as a table. */
function tableOf(
  [head = [], ...rows]: readonly (readonly string[])[],
  view: readonly string[],
  pages: ReadonlyMap<string, string | null>,
  linkOf: LinkOf,
): string {
  const cells = head.length * (rows.length + 1);
  if (cells > markdownLimits.maxTableCells)
    throw new MarkdownLimitError(
      'table-cells',
      markdownLimits.maxTableCells,
      cells,
    );
  const order = orderOf(head, view);
  const title = titleColumn(rows, pages);
  const line = (values: readonly string[]) => `| ${values.join(' | ')} |\n`;
  return [
    line(order.map((column) => cellText(oneLine(head[column] ?? '')))),
    line(order.map(() => '---')),
    ...rows.map((row) =>
      line(
        order.map((column) => {
          const value = row[column] ?? '';
          const page = column === title ? pages.get(oneLine(value)) : null;
          return page == null
            ? cellOf(value, linkOf)
            : `[${cellText(oneLine(value))}](${page})`;
        }),
      ),
    ),
  ].join('');
}

/** Answers for each line, in order, whether it is in a block of code. */
function codeReader(): (line: string) => boolean {
  let open = '';
  return (line) => {
    const [, marks = '', rest = ''] =
      /^[\s>]*(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (open === '') {
      open = marks;
      return marks !== '';
    }
    if (marks.startsWith(open) && rest.trim() === '') open = '';
    return true;
  };
}

type Callout = { readonly opening: string; readonly lines: string[] };

/** The lines of a callout as a quote, at the place of its first mark. */
function quoted({ opening, lines }: Callout): readonly string[] {
  const indent = opening.slice(0, opening.indexOf('<'));
  const inner = lines.map((line) =>
    line.startsWith(indent) ? line.slice(indent.length) : line.trimStart(),
  );
  while (inner.at(-1)?.trim() === '') inner.pop();
  while (inner[0]?.trim() === '') inner.shift();
  return inner.map((line) => `${indent}> ${line}`.trimEnd());
}

/** Deeper callouts than this stay as they are. */
const maxCallouts = 20;

/** The text of a page, with each callout as a quote and not as HTML. */
export function withQuotes(text: string): string {
  if (!text.includes('<aside>')) return text;
  const page: string[] = [];
  const open: Callout[] = [];
  const inCode = codeReader();
  for (const line of text.split(/\r?\n/)) {
    const mark = inCode(line) ? '' : line.trim();
    if (mark === '<aside>' && open.length < maxCallouts) {
      open.push({ opening: line, lines: [] });
      continue;
    }
    const closed = mark === '</aside>' ? open.pop() : undefined;
    const lines = open.at(-1)?.lines ?? page;
    for (const own of closed === undefined ? [line] : quoted(closed))
      lines.push(own);
  }
  // A callout with no end is no callout.
  return [
    ...page,
    ...open.flatMap(({ opening, lines }) => [opening, ...lines]),
  ].join('\n');
}

/** The lines after the title that hold the properties, with their links. */
function withRelations(text: string, linkOf: LinkOf): string {
  const lines = text.split('\n');
  let at = lines[0]?.startsWith('# ') === true ? 1 : 0;
  while (lines[at]?.trim() === '') at += 1;
  const same = (value: string) => value;
  const label = (value: string) => value.replace(/[\\[\]]/g, '\\$&');
  for (; /^[^:]+: /.test(lines[at] ?? ''); at += 1) {
    const line = lines[at] ?? '';
    const start = line.indexOf(': ') + 2;
    const pieces = piecesOf(line.slice(start).trimEnd(), linkOf);
    if (pieces.some(({ address }) => address !== null))
      lines[at] = line.slice(0, start) + written(pieces, same, label);
  }
  return lines.join('\n');
}

/** The path that an address of a file means, or `null` for no path. */
function pathAt(from: string, address: string): string | null {
  const parts = folderOf(from).split('/').slice(0, -1);
  let decoded: string;
  try {
    decoded = decodeURIComponent(address);
  } catch {
    return null;
  }
  for (const part of decoded.split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) return null;
    } else if (part !== '.' && part !== '') parts.push(part);
  }
  return parts.join('/');
}

/**
 * The text of a page with links that open. Notion links a view of a database
 * as a CSV file, also when the export has only a page for it.
 */
function withViews(
  text: string,
  from: string,
  paths: ReadonlySet<string>,
): string {
  if (!/%20[\da-f]{32}\.csv\)/.test(text)) return text;
  try {
    return mapRelativeReferences(text, from, (path, fragment) => {
      const page = path.replace(/\.csv$/, '.md');
      return paths.has(path) || !paths.has(page)
        ? null
        : `${portableRelativePath(from, page)}${fragment}`;
    }).text;
  } catch (error) {
    if (error instanceof MarkdownLimitError) return text;
    throw error;
  }
}

const textOf = async (file: SourceFile) => decodeText(await file.read()).text;

/** The title of a page, as the CSV file of its database writes it. */
async function titleOf(file: SourceFile): Promise<string> {
  const heading = /^\s*# (.*)/.exec(await textOf(file).catch(() => ''))?.[1];
  const name = cleanName(file.path);
  return oneLine(
    heading?.replace(/\\([!-/:-@[-`{-~])/g, '$1') ??
      name.slice(folderOf(name).length, -'.md'.length),
  );
}

type Database = { view?: SourceFile; all?: SourceFile };

/** Whether most of the notes have the code of a page of Notion. */
const mostCoded = (notes: readonly SourceFile[]): boolean =>
  notes.filter(({ path }) => codedNote.test(path)).length * 2 > notes.length;

/** One note with such a name does not make an export of Notion. */
function isExport(notes: readonly SourceFile[]): boolean {
  const pages = notes.filter(({ path }) => path.endsWith('.html'));
  // An export has notes of one kind, and the others are attachments.
  return (
    mostCoded(notes.filter(({ path }) => path.endsWith('.md'))) ||
    (pages.length * 2 >= notes.length &&
      mostCoded(pages.filter(({ path }) => !/(?:^|\/)index\.html$/.test(path))))
  );
}

/** The files of one archive with the names of the pages, or as they are. */
export function fromNotion(
  files: readonly SourceFile[],
): readonly SourceFile[] {
  const notes = files.filter(({ path }) => /\.(?:md|html)$/.test(path));
  if (!isExport(notes)) return files;

  const paths = new Set(
    files.map(({ path }) => path.replace(database, '$1.csv')),
  );
  const pagesIn = Map.groupBy(notes, ({ path }) => folderOf(path));
  const databases = new Map<string, Database>();
  for (const file of files) {
    const [, base, all] = database.exec(file.path) ?? [];
    if (base === undefined) continue;
    const found = databases.get(base) ?? {};
    databases.set(base, found);
    if (all === undefined) found.view ??= file;
    else found.all ??= file;
  }
  const titles = new Map<SourceFile, Promise<string>>();
  const linkFrom =
    (from: string): LinkOf =>
    (address) => {
      const path = pathAt(from, address);
      return path !== null && paths.has(path)
        ? portableRelativePath(from, path)
        : null;
    };

  /** The address of the one page with each title. */
  async function pagesOf(base: string, from: string) {
    const folder =
      pagesIn.get(`${base}/`) ??
      pagesIn.get(`${base.replace(/ [\da-f]{32}$/, '')}/`) ??
      pagesIn.get(folderOf(base)) ??
      [];
    const pages = new Map<string, string | null>();
    for (const page of folder) {
      const title = titles.get(page) ?? titleOf(page);
      titles.set(page, title);
      const name = await title;
      pages.set(
        name,
        pages.has(name) ? null : portableRelativePath(from, page.path),
      );
    }
    pages.delete('');
    return pages;
  }

  return files.flatMap((file): readonly SourceFile[] => {
    const { path, size, origin } = file;
    const name = cleanName(file.name ?? path);
    const [, base] = database.exec(path) ?? [];
    if (base !== undefined) {
      // The page of the table comes in, and the report names this file.
      if (paths.has(`${base}.html`)) return [{ ...file, name }];
      const { view, all } = databases.get(base) ?? {};
      const rows = all ?? view;
      if (rows === undefined || file !== (view ?? all)) return [];
      // The pages link to this name, also when only the file of all rows exists.
      const from = `${base}.csv`;
      return [
        {
          path: from,
          name: `${cleanName(from).slice(0, -'.csv'.length)}.md`,
          size: rows.size,
          origin,
          read: async () => {
            const [head = []] =
              view === undefined ? [] : csvRows(await textOf(view));
            return new TextEncoder().encode(
              tableOf(
                csvRows(await textOf(rows)),
                head,
                await pagesOf(base, from),
                linkFrom(from),
              ),
            );
          },
        },
      ];
    }
    if (!codedNote.test(path) || path.endsWith('.html'))
      return [name === path ? file : { ...file, name }];
    return [
      {
        path,
        name,
        size,
        origin,
        read: async () =>
          new TextEncoder().encode(
            withQuotes(
              withRelations(
                withViews(await textOf(file), path, paths),
                linkFrom(path),
              ),
            ),
          ),
      },
    ];
  });
}
