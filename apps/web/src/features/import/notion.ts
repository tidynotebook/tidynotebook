/**
 * The export of Notion as Markdown and CSV.
 *
 * Notion puts 32 hex digits after the name of each page, and gives a database
 * as a CSV file beside a folder with the page of each row. The notes lose the
 * digits, and the database becomes a note with a table whose rows open the
 * pages. The links of the pages stay as Notion wrote them, because the import
 * finds each file by its first path.
 */
import { portableRelativePath } from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
import type { SourceFile } from './sources.ts';

const pageId = / [\da-f]{32}(?=\.[^./]+$|\/)/g;
const database = /^(.+ [\da-f]{32})(_all)?\.csv$/;

const cleanName = (path: string) => path.replace(pageId, '');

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

const cellText = (value: string) =>
  value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[\\|]/g, String.raw`\$&`);

/** A database as a table. `pageOf` gives the address of the page of a row. */
function table(
  rows: readonly (readonly string[])[],
  pageOf: (title: string) => string | null,
): string {
  const [head = [], ...body] = rows;
  const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |\n`;
  return [
    line(head.map(cellText)),
    line(head.map(() => '---')),
    ...body.map((row) =>
      line(
        head.map((_, column) => {
          const value = row[column] ?? '';
          const text = cellText(value);
          const page = column === 0 ? pageOf(value.trim()) : null;
          return page === null
            ? text
            : `[${text.replace(/[[\]]/g, String.raw`\$&`)}](${page})`;
        }),
      ),
    ),
  ].join('');
}

/** The one page of each title in the folder of a database. */
function pagesIn(
  folders: readonly string[],
  files: readonly SourceFile[],
): ReadonlyMap<string, string | null> {
  const pages = new Map<string, string | null>();
  for (const { path } of files) {
    const slash = path.lastIndexOf('/');
    if (!path.endsWith('.md') || !folders.includes(path.slice(0, slash)))
      continue;
    const title = cleanName(path).slice(cleanName(path).lastIndexOf('/') + 1);
    const name = title.slice(0, -'.md'.length);
    pages.set(name, pages.has(name) ? null : path);
  }
  return pages;
}

function databaseNote(
  file: SourceFile,
  base: string,
  files: readonly SourceFile[],
): SourceFile {
  const path = `${base}.csv`;
  return {
    path,
    name: `${cleanName(`${base}/`).slice(0, -1)}.md`,
    size: file.size,
    origin: file.origin,
    read: async () => {
      const pages = pagesIn(
        [base, cleanName(`${base}/`).slice(0, -1)],
        files.filter((other) => other.origin === file.origin),
      );
      const rows = csvRows(decodeText(await file.read()).text);
      return new TextEncoder().encode(
        table(rows, (title) => {
          const page = pages.get(title);
          return page == null ? null : portableRelativePath(path, page);
        }),
      );
    },
  };
}

/** The text of a page, with each callout as a quote and not as HTML. */
export function withQuotes(text: string): string {
  return text.replace(
    /^<aside>\r?\n((?:(?!<\/?aside>).*\r?\n)*?)<\/aside>[ \t]*$/gm,
    (_, content: string) =>
      content
        .trim()
        .split(/\r?\n/)
        .map((line) => `> ${line}`.trimEnd())
        .join('\n'),
  );
}

function page({ path, size, origin, read }: SourceFile): SourceFile {
  return {
    path,
    name: cleanName(path),
    size,
    origin,
    read: async () =>
      new TextEncoder().encode(withQuotes(decodeText(await read()).text)),
  };
}

/** The files with the names of the pages, and a note for each database. */
export function fromNotion(
  files: readonly SourceFile[],
): readonly SourceFile[] {
  // A database has a file of its first view, and one of all its rows.
  const whole = new Set(
    files.flatMap(({ origin, path }) => {
      const [, base, all] = database.exec(path) ?? [];
      return base === undefined || all === undefined
        ? []
        : [`${String(origin)}:${base}`];
    }),
  );
  return files.flatMap((file): readonly SourceFile[] => {
    if (file.name !== undefined) {
      const name = cleanName(file.name);
      return [name === file.name ? file : { ...file, name }];
    }
    const [, base, all] = database.exec(file.path) ?? [];
    if (base !== undefined)
      return all === undefined && whole.has(`${String(file.origin)}:${base}`)
        ? []
        : [databaseNote(file, base, files)];
    const name = cleanName(file.path);
    if (name === file.path) return [file];
    return [name.endsWith('.md') ? page(file) : { ...file, name }];
  });
}
